import { globSync, readFileSync } from "node:fs";
import { findScenarios, findTestedIds } from "./lib/scenarios";

// The plan's fast track leaves out live email, which moves these to "Launch".
const movedToLaunch = new Set(["S07", "S09", "S43"]);

const scenarios = findScenarios(readFileSync("BUILD_PLAN.md", "utf8")).map((scenario) =>
  movedToLaunch.has(scenario.id) ? { ...scenario, when: "Launch" } : scenario,
);
const tested = findTestedIds(
  globSync("tests/**/*.{test,spec}.{ts,tsx}")
    .map((file) => readFileSync(file, "utf8"))
    .join("\n"),
);
const untested = scenarios.filter(({ id }) => !tested.has(id));

console.log(`${scenarios.length - untested.length} of ${scenarios.length} scenarios in the plan have a test.`);
for (const { id, situation, when } of untested) {
  console.log(`  no test  ${id}  ${when.padEnd(6)}  ${situation}`);
}
