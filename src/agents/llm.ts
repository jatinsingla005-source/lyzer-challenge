import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { z } from "zod";

export type Effort = "low" | "medium" | "high";

export interface Usage {
  /** Everything that went in, including what was saved to or read from the cache. */
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens?: number;
  cacheReadTokens?: number;
}

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0 };
export const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheWriteTokens: (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0),
  cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
});

export interface Request<T> {
  model: string;
  effort: Effort;
  system: string;
  messages: Anthropic.MessageParam[];
  schema: z.ZodType<T>;
  maxTokens: number;
  signal?: AbortSignal;
}

export interface Answer<T> {
  output: T;
  usage: Usage;
  /** The model's own message, to send back unchanged if there's a follow-up. */
  message: Anthropic.MessageParam;
}

/** The one way to reach a model. Tests pass their own, so they never spend money. */
export type Ask = <T>(request: Request<T>) => Promise<Answer<T>>;

export interface ToolSpec {
  name: string;
  description: string;
  input: z.ZodType;
}
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** One turn of an agent that can use tools. The schema is left out when a tool call is the whole answer. */
export interface TurnRequest {
  model: string;
  effort: Effort;
  system: string;
  messages: Anthropic.MessageParam[];
  tools: readonly ToolSpec[];
  schema?: z.ZodType;
  maxTokens: number;
  signal?: AbortSignal;
}
export interface Turn {
  /** Sent back unchanged on the next turn, including the model's thinking. */
  content: Anthropic.ContentBlockParam[];
  calls: ToolCall[];
  usage: Usage;
}
export type TakeTurn = (request: TurnRequest) => Promise<Turn>;

/** A run that can't finish, with a reason the assistant can read. Trying again wouldn't help. */
export class AgentProblem extends Error {
  constructor(
    message: string,
    readonly usage: Usage = NO_USAGE,
  ) {
    super(message);
  }
}

/** Dollars for a million tokens, which is the same as millionths of a dollar for one. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
};
// An unknown model is priced as the dearest one, so the daily limit still protects us.
export const costMicros = (model: string, { inputTokens, outputTokens, cacheWriteTokens = 0, cacheReadTokens = 0 }: Usage) => {
  const price = PRICES[model] ?? PRICES["claude-opus-5-6"]!;
  // Saving to the cache costs a quarter more than reading normally. Reading from it costs a tenth.
  const input = inputTokens - cacheWriteTokens - cacheReadTokens + cacheWriteTokens * 1.25 + cacheReadTokens * 0.1;
  return Math.ceil(input * price.input + outputTokens * price.output);
};

export const UNUSABLE = "The AI's answer couldn't be used.";
export const RUN_TIME_LIMIT_MS = 5 * 60_000;

type Body = Pick<Anthropic.MessageStreamParams, "model" | "max_tokens" | "system" | "messages" | "output_config" | "tools" | "tool_choice" | "cache_control">;

function connection(apiKey: string, fetch?: typeof globalThis.fetch) {
  // The SDK waits longer before each retry, and only retries rate limits and server errors.
  const client = new Anthropic({ apiKey, maxRetries: 3, timeout: RUN_TIME_LIMIT_MS, ...(fetch ? { fetch } : {}) });
  const once = async (body: Body, signal?: AbortSignal) => {
    const response = await client.messages
      .stream(body, { signal })
      .finalMessage()
      .catch((error: unknown) => {
        if (error instanceof Anthropic.APIUserAbortError) throw error;
        if (error instanceof Anthropic.APIError && error.status !== undefined && error.status < 500 && error.status !== 429) {
          console.error(`Claude refused the request with status ${error.status}.`);
          throw new AgentProblem("The AI service didn't accept the request.");
        }
        throw new AgentProblem("The AI service isn't responding.");
      });
    const { usage: used, stop_reason: reason, content } = response;
    const [cacheWriteTokens, cacheReadTokens] = [used.cache_creation_input_tokens ?? 0, used.cache_read_input_tokens ?? 0];
    const usage: Usage = {
      inputTokens: used.input_tokens + cacheWriteTokens + cacheReadTokens,
      outputTokens: used.output_tokens,
      cacheWriteTokens,
      cacheReadTokens,
    };
    if (reason === "refusal") throw new AgentProblem("The AI declined to work on this submission.", usage);
    if (reason === "max_tokens" || reason === "model_context_window_exceeded") {
      throw new AgentProblem("The submission is too long for the AI to finish.", usage);
    }
    return { content, usage, broken: reason === "schema_enforcement_failed" };
  };
  /** A reply that broke its own format is thrown away with its tool calls. Asking once more often works. */
  return async (body: Body, signal?: AbortSignal) => {
    const first = await once(body, signal);
    if (!first.broken) return first;
    const second = await once(body, signal).catch((error: unknown) => {
      throw error instanceof AgentProblem ? new AgentProblem(error.message, addUsage(first.usage, error.usage)) : error;
    });
    const usage = addUsage(first.usage, second.usage);
    if (second.broken) throw new AgentProblem(UNUSABLE, usage);
    return { content: second.content, usage };
  };
}

/** The format without the SDK's own reading of it, which would hide why a reply was cut off. We read the answer ourselves. */
function formatOf(schema: z.ZodType): Anthropic.JSONOutputFormat {
  const format = zodOutputFormat(schema);
  return { type: format.type, schema: format.schema };
}

/** What the model wrote as its answer, or undefined when it doesn't fit the schema. */
export function answerIn<T>(content: readonly Anthropic.ContentBlockParam[], schema: z.ZodType<T>): T | undefined {
  try {
    return schema.parse(JSON.parse(content.flatMap((block) => (block.type === "text" ? block.text : [])).join("")));
  } catch {
    return undefined;
  }
}

export function claude(apiKey: string): Ask {
  const send = connection(apiKey);
  return async ({ model, effort, system, messages, schema, maxTokens, signal }) => {
    const { content, usage } = await send(
      { model, max_tokens: maxTokens, system, messages, output_config: { effort, format: formatOf(schema) } },
      signal,
    );
    const output = answerIn(content, schema);
    if (output === undefined) throw new AgentProblem(UNUSABLE, usage);
    return { output, usage, message: { role: "assistant", content } };
  };
}

const toolParam = ({ name, description, input }: ToolSpec): Anthropic.Tool => ({
  name,
  description,
  strict: true,
  input_schema: transformJSONSchema(z.toJSONSchema(input) as Parameters<typeof transformJSONSchema>[0]) as Anthropic.Tool.InputSchema,
});

/** One turn at a time, for agents that use tools. Each turn reuses what the turns before it cached. */
export function claudeTurns(apiKey: string, fetch?: typeof globalThis.fetch): TakeTurn {
  const send = connection(apiKey, fetch);
  return async ({ model, effort, system, messages, tools, schema, maxTokens, signal }) => {
    const { content, usage } = await send(
      {
        model,
        max_tokens: maxTokens,
        system,
        messages,
        tools: tools.map(toolParam),
        tool_choice: { type: "auto" },
        cache_control: { type: "ephemeral" },
        output_config: { effort, ...(schema ? { format: formatOf(schema) } : {}) },
      },
      signal,
    );
    const calls = content.flatMap((block) => (block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : []));
    return { content: content as Anthropic.ContentBlockParam[], calls, usage };
  };
}
