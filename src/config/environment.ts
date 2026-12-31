import { z } from "zod";

/** Raise this when a phase ships. Variables become required from their phase. */
export const CURRENT_PHASE = 7;

export type Service = "web" | "worker";

type Variable = {
  services: readonly Service[];
  phase: number;
  schema: z.ZodType<string>;
  /** Variables the product can run without are never required. */
  hasDefault?: boolean;
};

const both = ["web", "worker"] as const;
const text = z.string().min(1);
const toggle = z.enum(["true", "false"], { error: 'must be "true" or "false"' });
const postgresUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\//, "must start with postgres:// or postgresql://");

export const variables = {
  DATABASE_URL: { services: both, phase: 0, schema: postgresUrl },
  AUTH_SECRET: {
    services: ["web"],
    phase: 0,
    schema: z.string().min(32, "must be at least 32 characters"),
  },
  APP_URL: {
    services: both,
    phase: 0,
    schema: z.url({ protocol: /^https?$/, error: "must be a full http or https address" }),
  },
  DEMO_MODE: { services: ["web"], phase: 2, schema: toggle, hasDefault: true },
  ANTHROPIC_API_KEY: { services: ["worker"], phase: 3, schema: text },
  AGENTS_ENABLED: { services: both, phase: 3, schema: toggle, hasDefault: true },
  MODEL_READER: { services: ["worker"], phase: 3, schema: text, hasDefault: true },
  MODEL_ANALYST: { services: ["worker"], phase: 3, schema: text, hasDefault: true },
  MODEL_CHECKER: { services: ["worker"], phase: 3, schema: text, hasDefault: true },
  MODEL_DRAFTER: { services: ["worker"], phase: 3, schema: text, hasDefault: true },
  MODEL_ANSWERER: { services: ["worker"], phase: 3, schema: text, hasDefault: true },
  DAILY_SPEND_LIMIT_USD: {
    services: ["worker"],
    phase: 3,
    schema: z.string().regex(/^\d+(\.\d+)?$/, "must be a number"),
    hasDefault: true,
  },
  CHECKER_ENABLED: { services: ["worker"], phase: 4, schema: toggle, hasDefault: true },
  // Without these the product works, but makes no backups. The worker and /api/health say so.
  BACKUP_S3_ENDPOINT: { services: ["worker"], phase: 7, schema: text, hasDefault: true },
  BACKUP_S3_BUCKET: { services: ["worker"], phase: 7, schema: text, hasDefault: true },
  BACKUP_S3_KEY_ID: { services: ["worker"], phase: 7, schema: text, hasDefault: true },
  BACKUP_S3_SECRET: { services: ["worker"], phase: 7, schema: text, hasDefault: true },
} as const satisfies Record<string, Variable>;

export type VariableName = keyof typeof variables;
export type Source = Readonly<Record<string, string | undefined>>;

export type VariableState =
  | { name: VariableName; status: "set" }
  | { name: VariableName; status: "missing"; required: boolean; phase: number }
  | { name: VariableName; status: "invalid"; problem: string };

export function inspectVariables(
  service: Service,
  source: Source,
  phase: number = CURRENT_PHASE,
): VariableState[] {
  return (Object.entries(variables) as [VariableName, Variable][])
    .filter(([, variable]) => variable.services.includes(service))
    .map(([name, variable]) => {
      const value = source[name];
      if (!value) {
        const required = !variable.hasDefault && variable.phase <= phase;
        return { name, status: "missing", required, phase: variable.phase };
      }
      const result = variable.schema.safeParse(value);
      if (result.success) return { name, status: "set" };
      return { name, status: "invalid", problem: result.error.issues[0]?.message ?? "is not valid" };
    });
}

/** Stops startup with the names, never the values, of anything missing or invalid. */
export function assertEnvironment(
  service: Service,
  source: Source = process.env,
  phase: number = CURRENT_PHASE,
): void {
  const problems = inspectVariables(service, source, phase).flatMap((state) => {
    if (state.status === "missing" && state.required) return [`${state.name} is missing`];
    if (state.status === "invalid") return [`${state.name} ${state.problem}`];
    return [];
  });
  if (problems.length > 0) {
    throw new Error(`The ${service} service can't start:\n  - ${problems.join("\n  - ")}`);
  }
}

export function requireVariable(name: VariableName, source: Source = process.env): string {
  const value = source[name];
  if (!value) throw new Error(`${name} is missing`);
  return value;
}
