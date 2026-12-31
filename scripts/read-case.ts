import { readFileSync } from "node:fs";
import path from "node:path";
import { requireVariable } from "@/config/environment";
import { claude, costMicros, type Effort } from "@/agents/llm";
import { type Material, readSubmission } from "@/agents/reader";
import { expectedFacts } from "@/domain/case-truth";
import { sameValue } from "@/domain/facts";
import { parseFile } from "@/parser";
import { loadCases } from "./data/load";

/**
 * Reads practice or demo cases with the real model and compares the facts with the known answers.
 * It spends money: about $0.05 a case. Usage: npx tsx scripts/read-case.ts demo-02-delmar [more cases]
 */
const [model, effort] = [process.env.MODEL_READER || "claude-sonnet-5-6", "low" as Effort];
const ask = claude(requireVariable("ANTHROPIC_API_KEY"));
let spent = 0;

for (const id of process.argv.slice(2)) {
  const set = id.split("-")[0] as "demo" | "practice" | "example";
  if (!["demo", "practice", "example"].includes(set)) throw new Error("The final set is only read by the scored test.");
  const truth = loadCases(set).find((each) => each.id === id);
  if (!truth) throw new Error(`There is no case ${id}.`);
  const folder = path.join("data", "generated", set, id);
  const email = JSON.parse(readFileSync(path.join(folder, "email.json"), "utf8")) as { subject: string; text: string; date: string; attachments: string[] };
  const documents: Material["documents"] = [];
  for (const [index, name] of email.attachments.entries()) {
    const parsed = await parseFile(name, readFileSync(path.join(folder, name)));
    if (!parsed.ok) throw new Error(`${name}: ${parsed.problem}`);
    documents.push({ number: index + 1, name, lines: parsed.lines, notes: parsed.notes });
  }
  const started = Date.now();
  const { facts, findings, usage } = await readSubmission(
    { documents, emails: [{ subject: email.subject, text: email.text, receivedOn: email.date.slice(0, 10), answer: false }], notes: [], questions: [] },
    ask,
    { model, effort },
  );
  spent += costMicros(model, usage);
  const expected = expectedFacts(truth);
  const same = (key: string, a: string | number, b: string | number) =>
    sameValue(a, b) || (/\.(address|use|construction)$|operations$/.test(key) && String(a).toLowerCase() === String(b).toLowerCase());
  const wrong: string[] = [];
  let right = 0;
  for (const { key, values } of expected) {
    const found = facts.find((fact) => fact.key === key)?.values.map(({ value }) => value) ?? [];
    const wanted = values.map(({ value }) => value);
    const ok = wanted.length === found.length && wanted.every((value) => found.some((each) => same(key, each, value)));
    if (ok) right++;
    else wrong.push(`  ${key}: expected ${JSON.stringify(wanted)}, found ${JSON.stringify(found)}`);
  }
  const extra = facts.filter(({ key }) => !expected.some((each) => each.key === key));
  console.log(`${id}: ${right} of ${expected.length} facts right, ${((Date.now() - started) / 1000).toFixed(0)} s, $${(costMicros(model, usage) / 1e6).toFixed(3)}`);
  if (wrong.length) console.log(wrong.join("\n"));
  if (extra.length) console.log(`  not in the answers: ${extra.map(({ key, values }) => `${key}=${values.map(({ value }) => value).join("/")}`).join("; ")}`);
  const { unclear, instructions, businesses, rejected } = findings;
  console.log(`  findings: ${JSON.stringify({ unclear, instructions, businesses, rejected })}`);
}
console.log(`Spent $${(spent / 1e6).toFixed(3)}.`);
