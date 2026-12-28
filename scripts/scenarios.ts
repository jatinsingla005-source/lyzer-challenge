import { globSync, readFileSync } from "node:fs";
import { findScenarios, findTestedIds } from "./lib/scenarios";

const scenarios = findScenarios(readFileSync("BUILD_PLAN.md", "utf8"));
const tested = findTestedIds(
  globSync("tests/**/*.test.{ts,tsx}")
    .map((file) => readFileSync(file, "utf8"))
    .join("\n"),
);
const untested = scenarios.filter(({ id }) => !tested.has(id));

console.log(`${scenarios.length - untested.length} of ${scenarios.length} scenarios in the plan have a test.`);
for (const { id, situation, when } of untested) {
  console.log(`  no test  ${id}  ${when.padEnd(6)}  ${situation}`);
}
