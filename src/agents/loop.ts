import type { z } from "zod";
import type { AgentName } from "@/domain/people";
import { addUsage, AgentProblem, answerIn, type Effort, NO_USAGE, type TakeTurn, type ToolCall, type TurnRequest, type Usage } from "./llm";
import { type Tool, type ToolContext, type ToolResult, TOOLS, toolsFor } from "./tools";

export interface AgentSettings {
  model: string;
  effort: Effort;
}

/** One line of the activity log. */
export interface Step {
  title: string;
  tool?: string;
  gate?: "allow" | "hold" | "refuse";
  details?: unknown;
  durationMs?: number;
}

/** What a run did and cost. The caller keeps it, so a run that fails is still on the record. */
export interface RunLog {
  steps: Step[];
  usage: Usage;
}
export const newLog = (): RunLog => ({ steps: [], usage: NO_USAGE });

export const TOOL_LIMITS: Record<AgentName, number> = { reader: 0, analyst: 12, checker: 6, drafter: 2 };
const MAX_TOKENS = 12_000;
export const UNUSABLE = "The AI's answer couldn't be used.";

export type Messages = TurnRequest["messages"];

interface AgentRun<T> {
  agent: AgentName;
  turn: TakeTurn;
  settings: AgentSettings;
  system: string;
  messages: Messages;
  context: ToolContext;
  log: RunLog;
  signal?: AbortSignal | undefined;
  schema?: z.ZodType<T>;
  /** Everything wrong with an answer. It's sent back once, and a second bad answer ends the run. */
  check?: (output: T, shown: string) => string[];
  /** For an agent whose answer is a tool call: what it handed in, once it has. */
  handedIn?: () => T | undefined;
}

const SENT_BACK = "Your answer can't be used yet:";

/** Everything the agent has been shown so far, for checking the figures it writes. Its own mistakes, quoted back, don't count. */
const shownIn = (messages: Messages) =>
  JSON.stringify(
    messages
      .filter(({ role, content }) => role === "user" && !(typeof content === "string" && content.startsWith(SENT_BACK)))
      .map(({ content }) => content),
  );

function useTool(agent: AgentName, { name, input }: ToolCall, context: ToolContext, log: RunLog, used: number): ToolResult {
  const started = performance.now();
  const known: Tool | undefined = TOOLS.find((tool) => tool.name === name);
  const refuse = (title: string, text: string) => {
    log.steps.push({ title, tool: name, gate: "refuse", details: { input, result: text } });
    return { text, isError: true };
  };
  if (!known) return refuse("Refused a tool that doesn't exist", `There is no tool called ${name}.`);
  if (!known.agents.includes(agent)) return refuse("Refused a tool this agent isn't allowed to use", `You aren't allowed to use ${name}.`);
  if (used >= TOOL_LIMITS[agent]) {
    return refuse(`Refused a tool call past the limit of ${TOOL_LIMITS[agent]}`, "You've reached the limit on tool calls. Give your answer now.");
  }
  const checked = known.input.safeParse(input);
  const result: ToolResult = checked.success
    ? known.run(checked.data as never, context)
    : { text: `Those inputs don't work: ${checked.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ")}`, isError: true };
  const why = checked.success ? String((checked.data as { why: string }).why).trim().replace(/\.$/, "") : "";
  log.steps.push({
    title: why ? `${known.did}: ${why}` : known.did,
    tool: name,
    gate: known.permission,
    details: { input, result: result.text },
    durationMs: Math.round(performance.now() - started),
  });
  return result;
}

/** Runs one agent until it answers. Code checks every tool call before it happens, and every answer. */
export async function runAgent<T>(run: AgentRun<T>): Promise<{ output: T; messages: Messages }> {
  const { agent, turn, settings, system, context, log, signal, schema, check, handedIn } = run;
  const tools = toolsFor(agent).map(({ name, description, input }) => ({ name, description, input }));
  const messages = [...run.messages];
  let used = 0;
  let warned = false;
  let retried = false;
  for (;;) {
    const { content, calls, usage } = await turn({
      ...settings,
      system,
      messages: [...messages],
      tools,
      ...(schema ? { schema } : {}),
      maxTokens: MAX_TOKENS,
      ...(signal ? { signal } : {}),
    }).catch((error: unknown) => {
      if (error instanceof AgentProblem) log.usage = addUsage(log.usage, error.usage);
      throw error;
    });
    log.usage = addUsage(log.usage, usage);
    messages.push({ role: "assistant", content });

    if (calls.length) {
      if (warned) throw new AgentProblem("The AI used too many steps, so we stopped it.");
      const results = calls.map((call) => {
        const over = used >= TOOL_LIMITS[agent];
        const result = useTool(agent, call, context, log, used);
        used += 1;
        warned ||= over;
        return { type: "tool_result" as const, tool_use_id: call.id, content: result.text, ...(result.isError ? { is_error: true } : {}) };
      });
      const output = handedIn?.();
      if (output !== undefined) return { output, messages };
      messages.push({ role: "user", content: results });
      continue;
    }

    const output = schema && answerIn(content, schema);
    const problems = output === undefined ? [schema ? "The answer doesn't have the right shape." : "Use the tool to hand in your answer."] : (check?.(output, shownIn(messages)) ?? []);
    if (output !== undefined && !problems.length) return { output, messages };
    if (retried) {
      log.steps.push({ title: "Rejected the answer after two tries", details: { problems } });
      throw new AgentProblem(UNUSABLE);
    }
    retried = true;
    log.steps.push({ title: "Sent the answer back to be corrected", details: { problems } });
    messages.push({
      role: "user",
      content: `${SENT_BACK}\n${problems.map((problem) => `- ${problem}`).join("\n")}\nGive the whole answer again with these fixed.`,
    });
  }
}
