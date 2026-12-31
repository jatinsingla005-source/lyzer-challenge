/** Tests write and delete freely, so they only ever run against a database named *_test. */
export function testDatabaseUrl(): string {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/jlyzer_test");
  if (!url.pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must name a database that ends in _test.");
  }
  return url.toString();
}
