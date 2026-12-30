import { spawnSync } from "node:child_process";
import { migrateDatabase } from "@/server/database/migrate";
import { testDatabaseUrl } from "../tests/support/database";

/** Builds the app with the component gallery included, then runs the browser tests. */
function run(...args: string[]): void {
  const { status } = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: { ...process.env, INCLUDE_GALLERY: "1" },
  });
  if (status !== 0) process.exit(status ?? 1);
}

await migrateDatabase(testDatabaseUrl());
run("node_modules/next/dist/bin/next", "build");
run("node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2));
