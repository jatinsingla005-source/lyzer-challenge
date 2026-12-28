import { resetTestDatabase } from "./reset-test-database";

export default async function setup(): Promise<void> {
  await resetTestDatabase();
}
