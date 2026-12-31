import type { JobWithMetadata } from "pg-boss";
import { AgentProblem } from "@/agents/llm";
import { standInPolicySystem } from "@/policy-system";
import { backUp } from "@/server/backup/nightly";
import type { BackupStorage } from "@/server/backup/storage";
import { connect } from "@/server/database/client";
import { kindOf } from "@/server/errors";
import { failUpdate, updateReport } from "@/server/files/feedback";
import { answerAsked, failQuestion } from "@/server/files/questions";
import { retryPolicy } from "@/server/files/policy";
import { failPreparation } from "@/server/files/preparation";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { checkHealth, recordHeartbeat } from "@/server/health";
import type { PreparationJob, QuestionJob, UpdateJob } from "@/server/jobs/preparation";
import { ANSWER_QUESTION, BACK_UP, createWorkerQueue, PREPARE_FILE, SYSTEM_CHECK, UPDATE_REPORT } from "@/server/jobs/queues";

const HEARTBEAT_EVERY_MS = 15_000;
const POLICY_RETRY_EVERY_MS = 30_000;
/** Of each kind of job. */
const AT_ONCE = 2;
/** 3 in the morning in Columbus. */
const BACK_UP_AT = "0 3 * * *";

export type RunningWorker = { stop: () => Promise<void> };

export async function startWorker(connectionString: string, reader: ReaderService, backups?: BackupStorage): Promise<RunningWorker> {
  const db = connect(connectionString, 4);
  const queue = createWorkerQueue(connectionString);
  await queue.start();
  await queue.work(SYSTEM_CHECK, { pollingIntervalSeconds: 1 }, async () => ({ handledBy: "worker" }));
  /** A problem the agents explain is shown at once. Anything else is tried again first. */
  const agentWork = <Job extends { submissionId: string }>(name: string, { doing, otherwise }: { doing: string; otherwise: string }, work: (job: Job) => Promise<string>, fail: (job: Job, problem: string) => Promise<void>) =>
    queue.work(name, { pollingIntervalSeconds: 1, localConcurrency: AT_ONCE, includeMetadata: true }, async ([job]: JobWithMetadata<Job>[]) => {
      const { data, retryCount, retryLimit } = job!;
      try {
        return { result: await work(data) };
      } catch (error) {
        if (error instanceof AgentProblem) {
          await fail(data, error.message);
          return { result: "failed" };
        }
        console.error(`${doing} ${data.submissionId} failed (try ${retryCount + 1}): ${kindOf(error)}`);
        if (retryCount < retryLimit) throw error;
        await fail(data, otherwise);
        return { result: "failed" };
      }
    });
  await agentWork<PreparationJob>(
    PREPARE_FILE,
    { doing: "Preparing file", otherwise: "The file couldn't be prepared." },
    (job) => prepareFile(db, job, reader),
    (job, problem) => failPreparation(db, job, problem),
  );
  await agentWork<UpdateJob>(
    UPDATE_REPORT,
    { doing: "Updating the report for file", otherwise: "The report couldn't be updated." },
    (job) => updateReport(db, job, reader),
    (job, problem) => failUpdate(db, job, problem),
  );
  await agentWork<QuestionJob>(
    ANSWER_QUESTION,
    { doing: "Answering a question about file", otherwise: "The question couldn't be answered." },
    (job) => answerAsked(db, job, reader),
    (job, problem) => failQuestion(db, job, problem),
  );

  if (backups) {
    await queue.work(BACK_UP, async () => backUp(db, connectionString, backups));
    await queue.schedule(BACK_UP, BACK_UP_AT, null, { tz: "America/New_York" });
    // A new or long-stopped product doesn't wait until the night.
    if ((await checkHealth(db)).backup !== "ok") await queue.send(BACK_UP, {}, { singletonKey: "first" });
  } else {
    await queue.unschedule(BACK_UP);
    console.log("Nightly backups are off, because the BACKUP_S3 variables aren't set.");
  }

  await recordHeartbeat(db);
  const heartbeat = setInterval(() => {
    recordHeartbeat(db).catch(() => console.error("The worker couldn't record its heartbeat."));
  }, HEARTBEAT_EVERY_MS);
  const policy = standInPolicySystem(db);
  const policyRetry = setInterval(() => {
    retryPolicy(db, policy).catch(() => console.error("The worker couldn't check the policy system."));
  }, POLICY_RETRY_EVERY_MS);

  return {
    async stop() {
      clearInterval(heartbeat);
      clearInterval(policyRetry);
      // Lets a running job finish. Anything unfinished goes back to the queue.
      await queue.stop({ graceful: true, timeout: 20_000 });
      await db.$client.end();
    },
  };
}
