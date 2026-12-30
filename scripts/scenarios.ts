import { globSync, readFileSync } from "node:fs";

/** Fast track moves these to Launch because they need live email. */
const MOVED_TO_LAUNCH = new Set(["S07", "S09", "S43"]);

const plan = readFileSync("BUILD_PLAN.md", "utf8");
const release1 = [...plan.matchAll(/^\| (S\d{2}) \|.*\| R1 \|$/gm)]
  .map((match) => match[1] ?? "")
  .filter((id) => !MOVED_TO_LAUNCH.has(id));

const tests = globSync("tests/**/*.{test,spec}.ts").map((file) => readFileSync(file, "utf8")).join("\n");
// A test's name starts with the scenarios it proves, such as "S01 ..." or "S37, S38 ...".
const tested = new Set([...tests.matchAll(/["'`]((?:S\d{2}, )*S\d{2}) /g)].flatMap((match) => match[1]?.split(", ") ?? []));
const untested = release1.filter((id) => !tested.has(id));

console.log(`Scenarios with a test: ${release1.length - untested.length} of ${release1.length}`);
if (untested.length > 0) console.log(`Without one yet: ${untested.join(", ")}`);
