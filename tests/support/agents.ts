import type { Advice, Revision } from "@/agents/analyst";
import type { Reply as AnswererReply } from "@/agents/answerer";
import type { Check } from "@/agents/checker";
import type { Update } from "@/agents/feedback";
import type { TakeTurn, TurnRequest } from "@/agents/llm";
import type { AnalysisService } from "@/server/files/analysis";
import type { ReaderService } from "@/server/files/reading";
import { analysisSettings, loadRecordedTurns } from "@/worker/reader";
import { standInReader } from "./reader";

type Agent = "analyst" | "checker" | "drafter" | "answerer";
type Answer = Partial<Advice> | Partial<Revision> | Partial<Update> | Partial<Check> | Partial<AnswererReply>;
/** One turn: an answer, some tool calls, or a failure. */
export type Reply = Answer | { calls: { name: string; input: unknown }[] } | Error;
type Script = Partial<Record<Agent, (Reply | ((request: TurnRequest) => Reply | Promise<Reply>))[]>>;

const agentOf = ({ tools, system }: TurnRequest): Agent =>
  tools.some(({ name }) => name === "request_send_email")
    ? "drafter"
    : system.startsWith("You are the second reviewer")
      ? "checker"
      : system.startsWith("You answer questions")
        ? "answerer"
        : "analyst";

/** Everything the agent was told first. */
export const briefOf = ({ messages }: TurnRequest) => String(messages[0]!.content);

/** The name of each statement in a draft the Checker is given. */
export const STATEMENT = /^((?:Reason|Strength|Concern) \d+|Condition|Claims sentence|Disaster sentence): /gm;

export function adviceFor(brief: string): Advice {
  const recommendation = /^A\d+ FAILED/m.test(brief) ? "decline" : /^R\d+ FAILED/m.test(brief) ? "refer" : "quote";
  return {
    finding: "A plain summary of this business.",
    recommendation,
    condition: null,
    reasons: [
      { text: "This is what the business does.", sources: ["insured.operations"] },
      { text: "This is when cover would begin.", sources: ["cover.start"] },
    ],
    strengths: [],
    concerns: [{ severity: "low", title: "Claims history", text: "Ask when the claims history was last updated.", sources: ["history.valuedOn"] }],
    claimsPattern: /^history\.claims\.1\.amount:/m.test(brief) ? { text: "This is what has gone wrong before.", sources: ["history.claims.1.amount"] } : null,
    disaster: /^risk\.catastrophe:/m.test(brief) ? { text: "This is what the application says about floods.", sources: ["risk.catastrophe"] } : null,
  };
}

const agreeing = (request: TurnRequest): Check => ({
  verdicts: [...briefOf(request).matchAll(STATEMENT)].map(([, claim]) => ({ claim: claim!, supported: true, why: "The source shows it." })),
  missed: [],
  agrees: true,
  why: "It follows from the facts.",
});

const letterFor = (brief: string) => ({
  calls: [
    {
      name: "request_send_email",
      input: {
        why: "The list is ready",
        subject: "Some details we need",
        opening: "We need a little more information from you.",
        questions: [...brief.matchAll(/^(\d+)\. (.+)$/gm)].map(([, number, text]) => ({ number: Number(number), text })),
        closing: "Reply to this email when you can.",
      },
    },
  ],
});

export const anAnswer: AnswererReply = { found: true, text: "This is what the business does.", sources: ["insured.operations"], brokerMayKnow: false };

/** Stands in for the models. An agent without a script gives a sensible answer every time. */
export function scriptedAgents(script: Script = {}) {
  const requests: { agent: Agent; request: TurnRequest }[] = [];
  const turn: TakeTurn = async (request) => {
    const agent = agentOf(request);
    requests.push({ agent, request });
    const count = requests.filter((each) => each.agent === agent).length;
    const listed = script[agent]?.[Math.min(count, script[agent].length) - 1];
    const brief = briefOf(request);
    const usual = { analyst: () => adviceFor(brief), checker: () => agreeing(request), drafter: () => letterFor(brief), answerer: () => anAnswer }[agent]();
    const reply = typeof listed === "function" ? await listed(request) : (listed ?? usual);
    if (reply instanceof Error) throw reply;
    const calls = "calls" in reply ? reply.calls.map((call, index) => ({ id: `call-${count}-${index}`, ...call })) : [];
    const answer = JSON.stringify({ ...usual, ...reply });
    return {
      content: calls.length ? calls.map((call) => ({ type: "tool_use" as const, ...call })) : [{ type: "text" as const, text: answer }],
      calls,
      usage: { inputTokens: 1_000, outputTokens: 100 },
    };
  };
  return { turn, requests, askedOf: (agent: Agent) => requests.filter((each) => each.agent === agent).map(({ request }) => request) };
}

export const analysisWith = (turn: TakeTurn, changes: Partial<AnalysisService> = {}): AnalysisService => ({
  ...analysisSettings({} as NodeJS.ProcessEnv),
  turn,
  ...changes,
});

/** Real recorded replies for the demo files, and stand-ins once something in a file has changed. */
export const standInAgents = (turn: TakeTurn = scriptedAgents().turn): ReaderService => ({
  ...standInReader(),
  analysis: analysisWith(turn, { recorded: loadRecordedTurns() }),
});
