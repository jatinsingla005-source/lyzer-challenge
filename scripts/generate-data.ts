import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASE_SETS } from "../src/domain/case-truth";
import { DATA, loadCases } from "./data/load";
import { renderCase } from "./data/render";
import { difficultFiles } from "./data/render/difficult";

const cases = loadCases(...CASE_SETS);
const root = join(DATA, "generated");
const rendered = await Promise.all(cases.map(async (truth) => ({ truth, files: (await renderCase(truth)).files })));

rmSync(root, { recursive: true, force: true });
for (const { truth, files } of rendered) {
  const folder = join(root, truth.set, truth.id);
  mkdirSync(folder, { recursive: true });
  for (const [name, bytes] of files) writeFileSync(join(folder, name), bytes);
}
const difficult = await difficultFiles();
mkdirSync(join(root, "difficult"), { recursive: true });
for (const [name, bytes] of difficult) writeFileSync(join(root, "difficult", name), bytes);
console.log(`Wrote ${rendered.reduce((sum, { files }) => sum + files.size, 0)} files for ${cases.length} submissions and ${difficult.size} difficult documents to data/generated.`);
