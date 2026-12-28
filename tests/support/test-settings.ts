/**
 * Settings for automated tests only. The password belongs to a database that
 * accepts connections from this computer (or the CI job) and nowhere else.
 */
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgres://ledger:ledger_local@localhost:5433/ledger_test";

export const testAppPort = 3100;

export const testSettings = {
  DATABASE_URL: testDatabaseUrl,
  AUTH_SECRET: "automated-tests-only-automated-tests-only",
  APP_URL: `http://localhost:${testAppPort}`,
};
