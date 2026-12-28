import { readEnv } from "@/server/env/read";

/** Stops the web app before it serves anything, if a setting is missing. */
export function requireWebSettings(): void {
  try {
    readEnv("web", process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "The web app's settings couldn't be read.");
    process.exit(1);
  }
}
