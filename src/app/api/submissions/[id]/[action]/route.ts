import { z } from "zod";
import { changing, oneOf, requestId } from "@/server/api/route";
import { ACTION_INPUTS, type ActionName, performAction } from "@/server/files/actions";
import { Problem } from "@/server/problems";

const ACTION_NAMES = Object.keys(ACTION_INPUTS) as ActionName[];

/** Every button that changes a file. The input depends on the action, so it's checked once the action is known. */
export const POST = changing(
  z.strictObject({ requestId, version: z.int().positive(), input: z.unknown() }),
  async ({ db, person, params, body: { requestId, version, input } }) => {
    const action = oneOf(ACTION_NAMES, params.action);
    const result = ACTION_INPUTS[action].safeParse(input ?? {});
    if (!result.success) throw new Problem("invalid", result.error.issues[0]!.message);
    return performAction(db, person, action, { fileId: params.id!, version, requestId }, result.data as never);
  },
);
