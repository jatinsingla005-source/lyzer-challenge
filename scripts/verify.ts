import { spawnSync } from "node:child_process";

// Everything except the evals, which cost money. It stops at the first failure.
const steps = ["lint", "typecheck", "test", "build", "test:e2e", "scenarios"];

for (const step of steps) {
  console.log(`\n--- ${step} ---`);
  const { status } = spawnSync("npm", ["run", "--silent", step], { stdio: "inherit" });
  if (status !== 0) {
    console.error(`\nverify stopped: ${step} failed.`);
    process.exit(1);
  }
}
console.log("\nverify passed.");
