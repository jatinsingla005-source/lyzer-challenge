import { variablesNeededBy, type ServiceName, type Variable } from "./variables";

export type Source = Readonly<Record<string, string | undefined>>;

export type Reading =
  | { state: "missing" }
  | { state: "invalid"; rule: string }
  | { state: "set"; value: string };

export function readVariable(variable: Variable, source: Source): Reading {
  const value = source[variable.name]?.trim() || variable.defaultValue;
  if (value === undefined) return { state: "missing" };
  if (!variable.schema.safeParse(value).success) return { state: "invalid", rule: variable.rule };
  return { state: "set", value };
}

export interface WorkerEnv {
  DATABASE_URL: string;
  APP_URL: string;
}

export interface WebEnv extends WorkerEnv {
  AUTH_SECRET: string;
}

interface EnvByService {
  web: WebEnv;
  worker: WorkerEnv;
}

/** Reads a service's settings, or throws naming every problem. The message never includes a value. */
export function readEnv<S extends ServiceName>(service: S, source: Source): EnvByService[S] {
  const values: Record<string, string> = {};
  const problems: string[] = [];

  for (const variable of variablesNeededBy(service)) {
    const reading = readVariable(variable, source);
    if (reading.state === "missing") {
      problems.push(`${variable.name} is missing (${variable.purpose.toLowerCase()})`);
    } else if (reading.state === "invalid") {
      problems.push(`${variable.name} is not valid: it ${reading.rule}`);
    } else {
      values[variable.name] = reading.value;
    }
  }

  if (problems.length > 0) {
    throw new Error(
      [
        `The ${service} service can't start. Fix these settings:`,
        ...problems.map((problem) => `  - ${problem}`),
        `On your computer, set them in .env.${service}. On Railway, set them on the ${service} service.`,
      ].join("\n"),
    );
  }

  return values as unknown as EnvByService[S];
}
