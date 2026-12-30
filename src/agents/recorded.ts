import { createHash } from "node:crypto";
import { z } from "zod";
import { NO_USAGE, type TakeTurn, type Turn, type TurnRequest } from "./llm";

/** One real turn from a model, kept so the demo's own files don't cost money each time. */
export interface RecordedTurn {
  hash: string;
  recordedAt: string;
  turn: Turn;
}

/** The same request always has the same hash. Any change to the prompt, tools or facts gives a new one. */
export const turnHash = ({ model, effort, system, messages, tools, schema, maxTokens }: TurnRequest): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        model,
        effort,
        maxTokens,
        system,
        tools.map(({ name, description, input }) => [name, description, z.toJSONSchema(input)]),
        schema ? z.toJSONSchema(schema) : null,
        messages,
      ]),
    )
    .digest("hex");

export interface Replayed {
  turn: TakeTurn;
  /** When the replies were recorded, if every one of them was. */
  recordedAt: () => Date | null;
}

/** Uses a recorded turn when there is one for exactly this request. Every check on it still runs. */
export function withRecorded(live: TakeTurn, recorded: ReadonlyMap<string, RecordedTurn>, beforeLive: () => Promise<void>): Replayed {
  let latest: string | null = null;
  let anyLive = false;
  return {
    turn: async (request) => {
      const saved = recorded.get(turnHash(request));
      if (saved) {
        latest = latest && latest > saved.recordedAt ? latest : saved.recordedAt;
        return { ...saved.turn, usage: NO_USAGE };
      }
      if (!anyLive) await beforeLive();
      anyLive = true;
      return live(request);
    },
    recordedAt: () => (latest && !anyLive ? new Date(latest) : null),
  };
}
