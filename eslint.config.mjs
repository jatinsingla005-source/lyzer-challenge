import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/", "node_modules/", "next-env.d.ts", "playwright-report/", "test-results/"] },
  ...coreWebVitals,
  ...typescript,
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "no-empty": ["error", { allowEmptyCatch: false }],
    },
  },
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(@/|(\\.\\./)+)(server|agents|app|components|parser|worker)(/|$)",
              message: "src/domain is pure: it can't use the database, the agents or the web app.",
            },
            {
              regex: "^(node:|next|react|pg|drizzle-orm)",
              message: "src/domain is pure: no database, network, clock or random values.",
            },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Date", property: "now", message: "Pass the time in as a value." },
        { object: "Math", property: "random", message: "Pass random values in." },
      ],
      "no-restricted-globals": ["error", "fetch", "process"],
    },
  },
];

export default config;
