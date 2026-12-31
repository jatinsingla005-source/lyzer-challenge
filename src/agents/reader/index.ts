import { createHash } from "node:crypto";
import type { Fact } from "@/domain/facts";
import { AgentProblem, type Ask, type Effort, type Usage } from "../llm";
import { type Material, prepareMaterial, type SourceMessage } from "./material";
import { READER_INSTRUCTIONS, READER_PROMPT_VERSION, type ReaderOutput, readerSchema } from "./prompt";
import { type Answer, type Rejected, toFacts, verify, withLastUpdates, withoutRepeatedCauses } from "./verify";

/** About 100,000 tokens. Longer than this and one run would cost too much and miss things. */
const MAX_CHARACTERS = 400_000;
const MAX_TOKENS = 32_000;

export interface ReaderSettings {
  model: string;
  effort: Effort;
}

export interface Finding {
  source: string;
  text: string;
}
export interface Findings {
  unclear: Finding[];
  instructions: Finding[];
  businesses: string[];
  rejected: Rejected[];
}
export interface ReadingResult {
  facts: Fact[];
  settled: Answer[];
  findings: Findings;
  usage: Usage;
}

/**
 * Two runs with the same hash would read the same thing. The day an answer arrived is left out, so
 * the sample brokers' replies still match their recordings tomorrow.
 */
export function hashOf(material: Material, { model, effort }: ReaderSettings): string {
  const undated = (message: SourceMessage) => (message.answer ? { ...message, receivedOn: "" } : message);
  const { text } = prepareMaterial({ ...material, emails: material.emails.map(undated), notes: material.notes.map(undated) });
  return createHash("sha256").update([READER_PROMPT_VERSION, model, effort, READER_INSTRUCTIONS, text].join("\n")).digest("hex");
}

const total = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

/** Reads a submission. A fact that isn't on its cited line gets one retry, and is then left out as missing. */
export async function readSubmission(material: Material, ask: Ask, settings: ReaderSettings, signal?: AbortSignal): Promise<ReadingResult> {
  const prepared = prepareMaterial(material);
  if (prepared.text.length > MAX_CHARACTERS) throw new AgentProblem("The submission is too long to read automatically.");
  const request = { ...settings, system: READER_INSTRUCTIONS, schema: readerSchema, maxTokens: MAX_TOKENS, ...(signal ? { signal } : {}) };
  const first = {
    role: "user" as const,
    content: `${prepared.text}\n\nRead this submission. Cite one line for every reading, and leave out anything that isn't written.`,
  };
  const answer = await ask({ ...request, messages: [first] });
  let { usage } = answer;
  let { readings, rejected } = verify(answer.output, prepared);
  if (rejected.length > 0) {
    const problems = rejected.map(({ key, source, why }) => `- ${key} (${source}): ${why}`).join("\n");
    const again = await ask({
      ...request,
      messages: [
        first,
        answer.message,
        {
          role: "user",
          content: `These readings failed the check and were dropped:\n${problems}\n\nReturn corrected readings for these only, and leave out any that aren't clearly written. Return empty lists for everything else.`,
        },
      ],
    }).catch((error: unknown) => {
      if (error instanceof AgentProblem) throw new AgentProblem(error.message, total(usage, error.usage));
      throw error;
    });
    usage = total(usage, again.usage);
    const checked = verify(again.output, prepared);
    const has = new Set(readings.map(({ key, sources }) => `${key} ${sources[0]}`));
    // The second try may cite a different line, so any new reading of a fact answers for it.
    const corrected = new Set(checked.readings.map(({ key }) => key));
    readings = [...readings, ...checked.readings];
    rejected = [...checked.rejected, ...rejected].filter(
      ({ key, source }, index, all) =>
        !corrected.has(key) && !has.has(`${key} ${source}`) && all.findIndex((each) => each.key === key && each.source === source) === index,
    );
  }
  const { unmask } = prepared.masked;
  const known = ({ source }: Finding) => prepared.lines.has(source);
  const { unclear, instructions, businesses } = answer.output;
  const findings: Findings = {
    unclear: unclear.filter(known),
    instructions: instructions.filter(known),
    businesses: businesses.length > 1 ? businesses.map(unmask) : [],
    rejected,
  };
  return { ...toFacts(withLastUpdates(withoutRepeatedCauses(readings)), prepared.answers), findings, usage };
}

export type { Answer, Material, ReaderOutput, Rejected };
