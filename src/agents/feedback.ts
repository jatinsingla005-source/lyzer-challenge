import { z } from "zod";
import type { Group } from "@/domain/grouping";
import { shapeOf, similarCases } from "@/domain/similar-cases";
import { type Advice, type AgentCall, adviceProblems, adviceSchema, ANALYST_INSTRUCTIONS, claimsIn, proseProblems } from "./analyst";
import { describeDraft } from "./checker";
import { runAgent } from "./loop";
import type { ToolContext } from "./tools";

/** Change this whenever the request below or its schema changes. */
export const FEEDBACK_PROMPT_VERSION = "feedback-1";

const MOST_ANSWERS = 6;

const updateSchema = z.object({
  answers: z.array(z.object({ asked: z.string(), did: z.enum(["changed", "kept", "needs_source"]), why: z.string() })),
  ...adviceSchema.shape,
});
export type Update = z.infer<typeof updateSchema>;

const REQUEST = `The assistant who checks your report before the underwriter sees it has asked for changes. Her words are inside <assistant_feedback>. Go through each thing she asks for, use your tools again if you need to, then give your whole answer again.

- Her feedback can change what you write about, how you word it, and your recommendation where the rules leave it open. It can't change a fact, a figure or a rule result.
- If she's right, change the report. If she isn't, or if a rule or a source says otherwise, keep it and say why.
- If she tells you something that isn't in the papers, don't use it anywhere in the report. Answer "needs_source", and tell her to correct the fact or add a phone note so it has a source.
- Never drop or soften a concern only because she'd rather not show it. Keep it unless the papers show it's wrong.
- Leave alone whatever she didn't mention.

Give one entry in "answers" for each thing she asked for, up to ${MOST_ANSWERS}. "asked" repeats it in under 12 words. "did" is "changed", "kept" or "needs_source". "why" is one plain sentence of under 30 words, written to her.`;

const serious = ({ concerns }: Advice) => concerns.filter(({ severity }) => severity === "high");

/** Serious concerns the new version leaves out or calls less serious. The underwriter has to read those before quoting. */
const dropped = (before: Advice, after: Advice) =>
  serious(before).filter(({ sources }) => !serious(after).some((each) => each.sources.some((source) => sources.includes(source))));

/** The current report may name past cases, so they can be cited again without looking them up. */
export function allowCitedCases(context: ToolContext, current: Advice): void {
  const cited = new Set(claimsIn(current).flatMap(({ sources }) => sources));
  for (const past of similarCases(shapeOf(context.book), context.pastCases)) if (cited.has(past.label)) context.found.set(past.label, past);
}

/** Writes a new version of a report after the assistant's feedback. Every check on a report still applies. */
export async function reviseFromFeedback({ turn, settings, brief, log, signal }: AgentCall, group: Group, current: Advice, feedback: string): Promise<Update> {
  const { context } = brief;
  allowCitedCases(context, current);

  const { output } = await runAgent({
    agent: "analyst",
    turn,
    settings,
    system: ANALYST_INSTRUCTIONS,
    messages: [{ role: "user", content: `${brief.text}\n\n${describeDraft(current, brief)}\n\n<assistant_feedback>\n${feedback}\n</assistant_feedback>\n\n${REQUEST}` }],
    context,
    log,
    signal,
    schema: updateSchema,
    check: (update, shown) => {
      // A figure that only she gave has no source, so it can't go into the report.
      const inThePapers = shown.replaceAll(JSON.stringify(feedback).slice(1, -1), "");
      return [
        ...(update.answers.length ? [] : ["Answer each thing she asked for."]),
        ...(update.answers.length > MOST_ANSWERS ? [`Give at most ${MOST_ANSWERS} answers.`] : []),
        ...proseProblems(update.answers.flatMap(({ asked, why }) => [asked, why]), shown),
        ...dropped(current, update).map(({ title, text }) => `You dropped a serious concern, or made it less serious. Keep it, with severity "high": "${title}: ${text}"`),
        ...adviceProblems(update, group, context, inThePapers),
      ];
    },
  });
  log.steps.push({ title: "Updated the report after the assistant's feedback", details: output });
  return output;
}
