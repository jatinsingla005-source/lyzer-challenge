import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Ask } from "@/agents/llm";
import { requireVariable } from "@/config/environment";
import { PREPARE_FILE, webQueue } from "@/server/jobs/queues";
import { startWorker } from "@/worker/run";
import { adviceFor, anAnswer, briefOf, scriptedAgents, STATEMENT, standInAgents } from "./agents";

/** The real worker for the browser tests, with recorded replies in place of the models. */
// Other tests leave files waiting, and they would be prepared first.
const queue = await webQueue();
await queue.deleteQueuedJobs(PREPARE_FILE);
await queue.stop();
// Once Delmar's broker has replied, its real recording is set aside: the stand-in Analyst has a serious concern and the Checker objects to one point.
const agents = scriptedAgents({
  analyst: [
    (request) => {
      const advice = adviceFor(briefOf(request));
      const asked = /<assistant_feedback>\n(.+)\n<\/assistant_feedback>/.exec(briefOf(request))?.[1];
      if (asked) return { ...advice, finding: "A plain summary, now with the roof.", answers: [{ asked, did: "changed" as const, why: "The headline now covers it." }] };
      if (!briefOf(request).includes("Delmar")) return advice;
      const concern = { severity: "high" as const, title: "Roof never inspected", text: "The roof at Akron has never been inspected.", sources: ["locations.2.yearBuilt"] };
      return { ...advice, concerns: [concern, ...advice.concerns] };
    },
  ],
  answerer: [(request) => (/<question>[^<]*inspected/.test(briefOf(request)) ? { found: false, text: "", sources: [], brokerMayKnow: true } : anAnswer)],
  checker: [
    (request) => {
      const claims = [...briefOf(request).matchAll(STATEMENT)].map(([, claim]) => claim!);
      return { verdicts: claims.map((claim) => ({ claim, supported: claim !== "Reason 1", why: "The application says more than this." })) };
    },
  ],
});
const service = standInAgents(agents.turn);
// The samples' papers have every detail. Lakefront's recording is set aside too, and its stand-in reading misses the deductible, so one report is incomplete.
const lakefront = z.object({ hash: z.string() }).parse(JSON.parse(readFileSync("data/recorded/demo-01-lakefront.json", "utf8")));
const readings = new Map(service.recorded);
readings.delete(lakefront.hash);
const ask: Ask = async (request) => {
  const reply = await service.ask(request);
  if (!String(request.messages[0]!.content).includes("Lakefront")) return reply;
  const { readings: found } = z.object({ readings: z.array(z.looseObject({ key: z.string() })) }).parse(reply.output);
  return { ...reply, output: request.schema.parse({ ...reply.output, readings: found.filter(({ key }) => key !== "terms.deductible") }) };
};
const answered = z.array(z.object({ hash: z.string() })).parse(JSON.parse(readFileSync("data/recorded/agents/demo-02-delmar.reply.json", "utf8")));
const recorded = new Map(service.analysis!.recorded);
for (const { hash } of answered) recorded.delete(hash);
// Every test shares this queue, and each new visitor adds eight files. Two workers keep the wait well inside the tests' limits.
const start = () => startWorker(requireVariable("DATABASE_URL"), { ...service, ask, recorded: readings, analysis: { ...service.analysis!, recorded } });
const workers = [await start(), await start()];
console.log("Worker started.");
process.on("SIGTERM", () => void Promise.all(workers.map((worker) => worker.stop())).then(() => process.exit(0)));
