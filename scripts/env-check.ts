import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Client } from "pg";
import {
  CURRENT_PHASE,
  inspectVariables,
  type Service,
  type Source,
  type VariableName,
  type VariableState,
} from "@/config/environment";

type Probe = (value: string) => Promise<string | null>;

/** Each probe returns null when the value works, or a reason that never includes the value. */
const probes: Partial<Record<VariableName, Probe>> = {
  DATABASE_URL: async (connectionString) => {
    const client = new Client({ connectionString, connectionTimeoutMillis: 5_000 });
    try {
      await client.connect();
      await client.query("select 1");
      return null;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? ` (${String(error.code)})` : "";
      return `could not connect${code}`;
    } finally {
      await client.end().catch(() => undefined);
    }
  },
  ANTHROPIC_API_KEY: async (key) => {
    try {
      const response = await fetch("https://api.anthropic.com/v1/models?limit=1", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(15_000),
      });
      return response.ok ? null : `Claude rejected it (HTTP ${response.status})`;
    } catch {
      return "could not reach Claude";
    }
  },
};

function sourceFor(service: Service): Source {
  const file = `.env.${service}`;
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  return { ...fromFile, ...process.env };
}

async function describe(state: VariableState, source: Source): Promise<{ text: string; ok: boolean }> {
  if (state.status === "invalid") return { text: `set, but ${state.problem}`, ok: false };
  if (state.status === "missing") {
    if (state.required) return { text: "missing", ok: false };
    const later = state.phase > CURRENT_PHASE;
    return { text: later ? `missing (not used until phase ${state.phase})` : "missing (using the default)", ok: true };
  }
  const probe = probes[state.name];
  if (!probe) return { text: "set", ok: true };
  const problem = await probe(source[state.name] ?? "");
  return problem ? { text: `set, but ${problem}`, ok: false } : { text: "works", ok: true };
}

let allOk = true;
for (const service of ["web", "worker"] as const) {
  const source = sourceFor(service);
  console.log(`\n${service}`);
  for (const state of inspectVariables(service, source)) {
    const { text, ok } = await describe(state, source);
    allOk &&= ok;
    console.log(`  ${ok ? " " : "!"} ${state.name}: ${text}`);
  }
}
process.exit(allOk ? 0 : 1);
