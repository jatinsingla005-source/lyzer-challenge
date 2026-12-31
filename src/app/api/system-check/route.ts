import { z } from "zod";
import { changing } from "@/server/api/route";
import { SYSTEM_CHECK, webQueue } from "@/server/jobs/queues";
import { requirePermission } from "@/server/permission";
import { Problem } from "@/server/problems";

/** Proves the web app can hand work to the worker. Limited to one job every 5 seconds. */
export const POST = changing(z.strictObject({}), async ({ db, person }) => {
  await requirePermission(db, person, "see_results");
  const id = await (await webQueue()).send(SYSTEM_CHECK, {}, { singletonSeconds: 5 });
  if (id === null) throw new Problem("too_many", "A check ran in the last few seconds. Try again shortly.");
  return { id };
});
