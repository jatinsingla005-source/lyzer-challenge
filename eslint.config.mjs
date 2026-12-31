import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["src/domain/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(@/|(\\.\\./)+)(server|agents|app|components|worker|parser)(/|$)",
              message: "src/domain must stay pure: no database, agents or web app.",
            },
            { group: ["node:*", "pg", "pg-boss", "drizzle-orm*", "next", "next/*"], message: "src/domain must stay pure." },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Date", property: "now", message: "Pass the time in." },
        { object: "Math", property: "random", message: "Pass random values in." },
      ],
    },
  },
  {
    files: ["src/**"],
    ignores: ["src/policy-system/**", "src/domain/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ regex: "policy-system/", message: "Use the policy system's API, never its tables." }] },
      ],
    },
  },
  globalIgnores([".next/**", ".next-e2e/**", "next-env.d.ts", "test-results/**", "playwright-report/**"]),
]);
