import { defineRailway, postgres, project, service } from "railway/iac";

export default defineRailway(() => {
  const db = postgres("postgres");
  // No GitHub source: `npm run deploy` uploads the code. See docs/decisions/0003-deploy-from-computer.md.
  // Both services migrate before they start. A database lock makes them take turns.
  const shared = { preDeploy: "npm run db:migrate" };

  const web = service("web", {
    ...shared,
    build: "npm run build",
    start: "npm run start",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      AUTH_SECRET: { generator: "${{secret(44)}}", isSealed: true },
      // Lets visitors continue as one of the invented people. It never opens a real account.
      DEMO_MODE: "true",
    },
  });

  const worker = service("worker", {
    ...shared,
    start: "npm run worker",
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      APP_URL: "https://${{web.RAILWAY_PUBLIC_DOMAIN}}",
    },
  });

  return project("tarnfield-ledger", {
    resources: [db, web, worker],
    // Typed into the Railway dashboard by hand, on the worker only. Without this
    // line, applying the file would delete it.
    variables: { ignore: ["worker/ANTHROPIC_API_KEY"] },
  });
});
