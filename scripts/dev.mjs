import { existsSync } from "node:fs";

// Next.js hands Node's own options to a child process, which refuses --env-file. So the file is read here instead.
if (existsSync(".env.web")) process.loadEnvFile(".env.web");
process.argv.push("dev");
await import("../node_modules/next/dist/bin/next");
