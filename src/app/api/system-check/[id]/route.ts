import { reading } from "@/server/api/route";
import { SYSTEM_CHECK, webQueue } from "@/server/jobs/queues";
import { requirePermission } from "@/server/permission";
import { Problem } from "@/server/problems";

export const GET = reading(async ({ db, person, params }) => {
  await requirePermission(db, person, "see_results");
  const job = await (await webQueue()).getJobById(SYSTEM_CHECK, params.id!);
  if (!job) throw new Problem("hidden", "This check doesn't exist.", "hidden");
  return { id: job.id, state: job.state };
});
