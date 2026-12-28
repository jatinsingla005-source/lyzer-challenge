import { z } from "zod";

export type ServiceName = "web" | "worker";

const phases = ["0", "1", "2", "3", "4", "5", "5A", "6", "7"] as const;
export type Phase = (typeof phases)[number];

/** The phase of BUILD_PLAN.md this code has reached. Later variables aren't required yet. */
export const currentPhase: Phase = "0";

export interface Variable {
  name: string;
  purpose: string;
  services: readonly ServiceName[];
  neededFrom: Phase;
  /** Used when the variable isn't set. A variable with a default is never "missing". */
  defaultValue?: string;
  schema: z.ZodType<string>;
  /** What a valid value looks like. Shown in place of the value itself. */
  rule: string;
}

const both = ["web", "worker"] as const;
const web = ["web"] as const;
const worker = ["worker"] as const;

const filled = z.string().min(1);
const onOff = z.enum(["true", "false"]);

const text = { schema: filled, rule: "must not be empty" };
const toggle = { schema: onOff, rule: 'must be "true" or "false"' };

/** Appendix B of BUILD_PLAN.md, in the same order. */
export const variables: readonly Variable[] = [
  {
    name: "DATABASE_URL",
    purpose: "Postgres connection",
    services: both,
    neededFrom: "0",
    schema: z.url({ protocol: /^postgres(ql)?$/, hostname: /.+/ }),
    rule: "must start with postgres:// or postgresql://",
  },
  {
    name: "AUTH_SECRET",
    purpose: "Session signing",
    services: web,
    neededFrom: "0",
    schema: z.string().min(32),
    rule: "must be at least 32 characters",
  },
  {
    name: "APP_URL",
    purpose: "Public address",
    services: both,
    neededFrom: "0",
    schema: z.url({ protocol: /^https?$/, hostname: /.+/ }),
    rule: "must start with http:// or https://",
  },
  {
    name: "DEMO_MODE",
    purpose: 'Allows demo sign-in and "Start again"',
    services: web,
    neededFrom: "2",
    defaultValue: "false",
    ...toggle,
  },
  { name: "ANTHROPIC_API_KEY", purpose: "Claude API", services: worker, neededFrom: "3", ...text },
  {
    name: "AGENTS_ENABLED",
    purpose: "Turns all agents off, leaving the manual process",
    services: both,
    neededFrom: "3",
    defaultValue: "true",
    ...toggle,
  },
  { name: "MODEL_READER", purpose: "Model for the reader", services: worker, neededFrom: "3", ...text },
  { name: "MODEL_ANALYST", purpose: "Model for the analyst", services: worker, neededFrom: "3", ...text },
  { name: "MODEL_CHECKER", purpose: "Model for the checker", services: worker, neededFrom: "3", ...text },
  { name: "MODEL_DRAFTER", purpose: "Model for the drafter", services: worker, neededFrom: "3", ...text },
  {
    name: "DAILY_SPEND_LIMIT_USD",
    purpose: "Pauses new runs above this amount",
    services: worker,
    neededFrom: "3",
    defaultValue: "10",
    schema: z.string().regex(/^\d+(\.\d{1,2})?$/),
    rule: "must be an amount in dollars, such as 10",
  },
  {
    name: "CHECKER_ENABLED",
    purpose: "Turns the second agent on or off",
    services: worker,
    neededFrom: "4",
    defaultValue: "true",
    ...toggle,
  },
  { name: "EMAIL_API_KEY", purpose: "Reads and sends live email", services: worker, neededFrom: "5A", ...text },
  {
    name: "EMAIL_WEBHOOK_SECRET",
    purpose: "Proves a webhook came from the email service",
    services: web,
    neededFrom: "5A",
    ...text,
  },
  { name: "EMAIL_DOMAIN", purpose: "The domain for workspace addresses", services: both, neededFrom: "5A", ...text },
  { name: "BACKUP_S3_ENDPOINT", purpose: "Where nightly backups go", services: worker, neededFrom: "7", ...text },
  { name: "BACKUP_S3_BUCKET", purpose: "Where nightly backups go", services: worker, neededFrom: "7", ...text },
  { name: "BACKUP_S3_KEY_ID", purpose: "Where nightly backups go", services: worker, neededFrom: "7", ...text },
  { name: "BACKUP_S3_SECRET", purpose: "Where nightly backups go", services: worker, neededFrom: "7", ...text },
  { name: "ALERT_EMAIL", purpose: "Who is told when something breaks", services: worker, neededFrom: "7", ...text },
];

export function variablesNeededBy(service: ServiceName): Variable[] {
  const reached = phases.indexOf(currentPhase);
  return variables.filter(
    ({ services, neededFrom }) => services.includes(service) && phases.indexOf(neededFrom) <= reached,
  );
}
