import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { z } from "zod";
import { addUsage, AgentProblem, answerIn, type Ask, type Effort, NO_USAGE, type TakeTurn, type ToolSpec, type Turn, type TurnRequest, type Usage } from "@/agents/llm";

/**
 * Runs the agents through GitHub Copilot, for accuracy tests only. The product never uses this.
 * The agents, their instructions, tools and checks are the product's own. Only the connection differs.
 */

type Json = Record<string, unknown>;
interface CopilotTool {
  name: string;
  description: string;
  parameters: Json;
  skipPermission: true;
  defer: "never";
  handler: (input: unknown, call: { toolCallId: string }) => Promise<{ textResultForLlm: string; resultType: "success" | "failure" }>;
}
/** The parts of the Copilot SDK used here. It's installed separately, so its own types may not be there. */
export interface CopilotSession {
  on(listener: (event: { type: string; data: Json }) => void): unknown;
  send(message: { prompt: string; responseSchema?: Json }): Promise<unknown>;
  abort(): Promise<void>;
}
export interface CopilotClient {
  createSession(options: Json & { tools: CopilotTool[] }): Promise<CopilotSession>;
}

/** Copilot writes model versions with a dot. */
export const copilotModel = (model: string) => model.replace(/-(\d+)$/, ".$1");

const DATE_LINE = /^<current_datetime>[^<]*<\/current_datetime>\n\n/;
const jsonSchema = (schema: z.ZodType) => transformJSONSchema(z.toJSONSchema(schema) as Parameters<typeof transformJSONSchema>[0]) as unknown as Json;

interface Expected {
  model: string;
  effort: Effort;
  maxTokens: number;
  tools: Json[];
}
interface SentBlock {
  type: string;
  text?: string;
  content?: string | { text?: string }[];
}
interface Sent extends Json {
  model: string;
  system?: string | SentBlock[];
  messages: { role: string; content: string | SentBlock[] }[];
  tools?: Json[];
  output_config?: { effort?: string; format?: { schema?: unknown } };
}

/** The same whatever order an object's fields are in. */
const written = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === "object" && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).toSorted(([a], [b]) => (a < b ? -1 : 1))) : part,
  ) ?? "none";

/**
 * Makes each request what the product would have sent, and refuses one that says anything the product didn't.
 * Copilot adds today's date to the first message and allows longer answers, so both are put back.
 */
export class RequestCheck {
  readonly #agents = new Map<string, Expected>();
  readonly #said = new Set<string>();
  readonly #formats = new Set<string>();
  /** Anything that means the run didn't test the product. */
  readonly differences: string[] = [];

  expect(system: string, agent: Expected): void {
    this.#agents.set(system, agent);
  }
  said(text: string): void {
    this.#said.add(text);
  }
  asked(format: unknown): void {
    this.#formats.add(written(format));
  }
  #refuse(difference: string): never {
    this.differences.push(difference);
    throw new Error(difference);
  }

  corrected(body: Sent): Sent {
    const system = typeof body.system === "string" ? body.system : (body.system ?? []).map(({ text }) => text).join("\n");
    const agent = this.#agents.get(system);
    if (!agent) this.#refuse("Copilot changed an agent's instructions.");
    if (body.model !== agent.model) this.#refuse(`Copilot used ${body.model} in place of ${agent.model}.`);
    if (body.output_config?.effort !== agent.effort) this.#refuse(`Copilot used ${body.output_config?.effort} effort in place of ${agent.effort}.`);
    const tools = (body.tools ?? []).map(({ name, description, input_schema }) => ({ name, description, input_schema }));
    if (written(tools) !== written(agent.tools)) this.#refuse(`Copilot changed the tools it offered: ${tools.map(({ name }) => String(name)).join(", ") || "none"}.`);
    const format = body.output_config?.format?.schema;
    if (!this.#formats.has(written(format))) this.#refuse("Copilot changed the form an answer has to take.");
    const known = (text = "") => {
      const ours = text.replace(DATE_LINE, "");
      if (!this.#said.has(ours)) this.#refuse(`Copilot sent something we didn't write: "${ours.slice(0, 200)}"`);
      return ours;
    };
    const messages = body.messages.map((message) => {
      if (message.role === "assistant") return message;
      if (typeof message.content === "string") return { ...message, content: known(message.content) };
      const content = message.content.map((block) => {
        if (block.type === "text") return { ...block, text: known(block.text) };
        if (block.type !== "tool_result") return this.#refuse(`Copilot sent a block we didn't write: ${block.type}.`);
        known(typeof block.content === "string" ? block.content : (block.content ?? []).map(({ text }) => text).join(""));
        return block;
      });
      return { ...message, content };
    });
    return {
      ...body,
      messages,
      max_tokens: agent.maxTokens,
      ...(body.tools?.length ? { tools: body.tools.map((tool) => ({ ...tool, strict: true })) } : {}),
    };
  }
}

type Content = Turn["content"];
interface ToolAnswer {
  text: string;
  failed: boolean;
}

/** One agent's conversation. Copilot keeps the history, so each turn only sends what's new. */
class Conversation {
  #session: CopilotSession | undefined;
  #turn = Promise.withResolvers<Turn>();
  #usage: Usage = NO_USAGE;
  #last = "";
  readonly #answers = new Map<string, PromiseWithResolvers<ToolAnswer>>();

  constructor(
    readonly model: string,
    readonly check: RequestCheck,
  ) {}

  #answer(id: string) {
    const answer = this.#answers.get(id) ?? Promise.withResolvers<ToolAnswer>();
    this.#answers.set(id, answer);
    return answer;
  }

  async open(client: CopilotClient, { system, effort, maxTokens, tools }: Pick<TurnRequest, "system" | "effort" | "maxTokens" | "tools">): Promise<void> {
    this.check.expect(system, { model: copilotModel(this.model), effort, maxTokens, tools: tools.map(({ name, description, input }) => ({ name, description, input_schema: jsonSchema(input) })) });
    const tool = ({ name, description, input }: ToolSpec): CopilotTool => ({
      name,
      description,
      parameters: jsonSchema(input),
      skipPermission: true,
      defer: "never",
      handler: async (_input, { toolCallId }) => {
        const { text, failed } = await this.#answer(toolCallId).promise;
        return { textResultForLlm: text, resultType: failed ? "failure" : "success" };
      },
    });
    this.#session = await client.createSession({
      model: copilotModel(this.model),
      reasoningEffort: effort,
      systemMessage: { mode: "replace", content: system },
      tools: tools.map(tool),
      availableTools: tools.length ? ["custom:*"] : [],
      // Otherwise long results are swapped for a file name, and long conversations are summarised.
      largeOutput: { enabled: false },
      infiniteSessions: { enabled: false },
      enableSessionTelemetry: false,
    });
    this.#session.on(({ type, data }) => this.#heard(type, data));
  }

  #fail(message: string): void {
    this.#turn.reject(new AgentProblem(message, this.#usage));
  }

  #heard(type: string, data: Json): void {
    if (type === "assistant.usage") {
      const count = (name: string) => Number(data[name] ?? 0);
      this.#usage = addUsage(this.#usage, {
        inputTokens: count("inputTokens"),
        outputTokens: count("outputTokens"),
        cacheWriteTokens: count("cacheWriteTokens"),
        cacheReadTokens: count("cacheReadTokens"),
      });
      if (data.responseModel !== undefined && data.responseModel !== this.model) this.check.differences.push(`${String(data.responseModel)} answered in place of ${this.model}.`);
      if (data.finishReason === "length") this.#fail("The submission is too long for the AI to finish.");
      if (data.finishReason === "content_filter") this.#fail("The AI declined to work on this submission.");
    } else if (type === "assistant.message") {
      const text = String(data.content ?? "");
      const calls = ((data.toolRequests ?? []) as { toolCallId: string; name: string; arguments: unknown }[]).map((call) => ({ id: call.toolCallId, name: call.name, input: call.arguments }));
      if (calls.length) this.#finish([...(text ? [{ type: "text" as const, text }] : []), ...calls.map((call) => ({ type: "tool_use" as const, ...call }))], calls);
      else this.#last = text;
    } else if (type === "session.idle") {
      if (this.#last) this.#finish([{ type: "text", text: this.#last }], []);
      else this.#fail("The AI service isn't responding.");
    } else if (type === "session.error") {
      console.error(`Copilot reported a problem: ${String(data.message ?? data.errorType)}`);
      this.#fail("The AI service isn't responding.");
    }
  }

  #finish(content: Content, calls: Turn["calls"]): void {
    this.#turn.resolve({ content, calls, usage: this.#usage });
  }

  async next({ content }: TurnRequest["messages"][number], schema: z.ZodType | undefined, signal: AbortSignal | undefined): Promise<Turn> {
    signal?.throwIfAborted();
    this.#turn = Promise.withResolvers<Turn>();
    this.#usage = NO_USAGE;
    this.#last = "";
    const { promise, reject } = this.#turn;
    const stop = () => {
      reject(signal!.reason);
      void this.#session!.abort().catch(() => undefined);
    };
    signal?.addEventListener("abort", stop, { once: true });
    const format = schema && (zodOutputFormat(schema).schema as Json);
    this.check.asked(format);
    try {
      if (typeof content === "string") {
        this.check.said(content);
        this.#session!.send({ prompt: content, ...(format ? { responseSchema: format } : {}) }).catch(() => this.#fail("The AI service isn't responding."));
      } else {
        for (const block of content) {
          if (block.type !== "tool_result" || typeof block.content !== "string") throw new Error("Only tool results can be sent this way.");
          this.check.said(block.content);
          this.#answer(block.tool_use_id).resolve({ text: block.content, failed: block.is_error === true });
        }
      }
      return await promise;
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }
}

/** The two connections the agents need, both through one signed-in Copilot client. */
export function copilotAgents(client: CopilotClient, check: RequestCheck): { ask: Ask; turn: TakeTurn } {
  // An agent passes back the exact message it was given, which says which conversation it belongs to.
  const conversations = new WeakMap<object, Conversation>();
  const turn: TakeTurn = async ({ model, messages, schema, signal, ...agent }) => {
    const before = messages.at(-2)?.content;
    let conversation = typeof before === "object" ? conversations.get(before) : undefined;
    if (!conversation) {
      if (messages.length !== 1) throw new Error("A conversation can only be continued from its last message.");
      conversation = new Conversation(model, check);
      await conversation.open(client, agent);
    }
    const result = await conversation.next(messages.at(-1)!, schema, signal);
    conversations.set(result.content, conversation);
    return result;
  };
  const ask: Ask = async ({ schema, ...request }) => {
    const { content, usage } = await turn({ ...request, tools: [], schema });
    const output = answerIn(content, schema);
    if (output === undefined) throw new AgentProblem("The AI's answer couldn't be used.", usage);
    return { output, usage, message: { role: "assistant", content } };
  };
  return { ask, turn };
}
