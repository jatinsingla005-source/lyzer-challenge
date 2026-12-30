import { assertEnvironment } from "@/config/environment";

try {
  assertEnvironment("web");
} catch (error) {
  console.error(error instanceof Error ? error.message : "The web app failed to start.");
  process.exit(1);
}
