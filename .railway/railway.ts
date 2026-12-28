import { defineRailway, github, postgres, preserve, project, service } from "railway/iac";

const source = github("jatinsingla005-source/lyzer-challenge", { branch: "main" });

export default defineRailway(() => {
  const db = postgres("Postgres");

  const web = service("web", {
    source,
    build: "npm run build",
    preDeploy: "npm run db:migrate",
    start: "npm run start",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      // Set by hand in Railway, so neither value is ever in this file.
      AUTH_SECRET: preserve(),
      APP_URL: preserve(),
    },
  });

  const worker = service("worker", {
    source,
    build: "npm run typecheck",
    start: "npm run start:worker",
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      APP_URL: preserve(),
      // Longer than the worker's own 25-second limit for finishing or handing back a job.
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "30",
    },
  });

  return project("tarnfield-ledger", { resources: [db, web, worker] });
});
