import { addTestJob } from "@/server/jobs/test-job";
import { webJobs } from "@/server/web";

export async function POST(): Promise<Response> {
  const id = await addTestJob(await webJobs());
  return id === null
    ? Response.json({ error: "A test job was already added this minute." }, { status: 429 })
    : Response.json({ id }, { status: 202 });
}
