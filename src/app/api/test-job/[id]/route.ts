import { z } from "zod";
import { readTestJob } from "@/server/jobs/test-job";
import { webJobs } from "@/server/web";

export async function GET(_request: Request, { params }: RouteContext<"/api/test-job/[id]">): Promise<Response> {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return Response.json({ error: "That isn't a job ID." }, { status: 400 });

  const job = await readTestJob(await webJobs(), id.data);
  return job
    ? Response.json(job, { headers: { "Cache-Control": "no-store" } })
    : Response.json({ error: "There is no such job." }, { status: 404 });
}
