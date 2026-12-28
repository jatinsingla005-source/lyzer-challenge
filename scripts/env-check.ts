import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { readVariable, type Source } from "@/server/env/read";
import { variablesNeededBy, type ServiceName, type Variable } from "@/server/env/variables";

/** Proves a value works by using it. Returns null on success, or a reason that never includes the value. */
type Check = (value: string) => Promise<string | null>;

const checks: Readonly<Record<string, Check>> = {
  async DATABASE_URL(connectionString) {
    const client = new Client({ connectionString, connectionTimeoutMillis: 5_000 });
    try {
      await client.connect();
      await client.query("SELECT 1");
      return null;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "no error code";
      return `the database didn't accept the connection (${code})`;
    } finally {
      await client.end().catch(() => undefined);
    }
  },
};

async function describe(variable: Variable, source: Source): Promise<{ ok: boolean; text: string }> {
  const reading = readVariable(variable, source);
  if (reading.state === "missing") return { ok: false, text: "missing" };
  if (reading.state === "invalid") return { ok: false, text: `set, but it ${reading.rule}` };

  const check = checks[variable.name];
  if (!check) return { ok: true, text: "set" };
  const problem = await check(reading.value);
  return problem === null ? { ok: true, text: "works" } : { ok: false, text: `set, but ${problem}` };
}

let everythingReady = true;

for (const service of ["web", "worker"] satisfies ServiceName[]) {
  const file = `.env.${service}`;
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  for (const variable of variablesNeededBy(service)) {
    const { ok, text } = await describe(variable, { ...fromFile, ...process.env });
    everythingReady &&= ok;
    console.log(`${service.padEnd(7)}${variable.name}: ${text}`);
  }
}

if (!everythingReady) {
  console.log("\nSome settings need attention. Add them to .env.web and .env.worker, then run this again.");
  process.exitCode = 1;
}
