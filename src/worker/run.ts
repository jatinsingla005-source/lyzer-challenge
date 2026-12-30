import type { JobWithMetadata } from "pg-boss";
import { AgentProblem } from "@/agents/llm";
import { standInPolicySystem } from "@/policy-system";
import { backUp } from "@/server/backup/nightly";
import type { BackupStorage } from "@/server/backup/storage";
import { connect } from "@/server/database/client";
import { kindOf } from "@/server/errors";
import { retryPolicy } from "@/server/files/policy";
import { failPreparation } from "@/server/files/preparation";
import { prepareFile, type ReaderService } from "@/server/files/reading";
import { checkHealth, recordHeartbeat } from "@/server/health";
import type { PreparationJob } from "@/server/jobs/preparation";
import { BACK_UP, createWorkerQueue, PREPARE_FILE, SYSTEM_CHECK } from "@/server/jobs/queues";

const HEARTBEAT_EVERY_MS = 15_000;
const POLICY_RETRY_EVERY_MS = 30_000;
const PREPARING_AT_ONCE = 2;
/** 3 in the morning in Columbus. */
const BACK_UP_AT = "0 3 * * *";

export type RunningWorker = { stop: () => Promise<void> };

export async function startWorker(connectionString: string, reader: ReaderService, backups?: BackupStorage): Promise<RunningWorker> {
  const db = connect(connectionString, 4);
  const queue = createWorkerQueue(connectionString);
  await queue.start();
  await queue.work(SYSTEM_CHECK, { pollingIntervalSeconds: 1 }, async () => ({ handledBy: "worker" }));
  await queue.work(
    PREPARE_FILE,
    { pollingIntervalSeconds: 1, localConcurrency: PREPARING_AT_ONCE, includeMetadata: true },
    async ([job]: JobWithMetadata<PreparationJob>[]) => {
      const { data, retryCount, retryLimit } = job!;
      try {
        return { result: await prepareFile(db, data, reader) };
      } catch (error) {
        if (error instanceof AgentProblem) {
          await failPreparation(db, data, error.message);
          return { result: "failed" };
        }
        console.error(`Preparing file ${data.submissionId} failed (try ${retryCount + 1}): ${kindOf(error)}`);
        if (retryCount < retryLimit) throw error;
        await failPreparation(db, data, "The file couldn't be prepared.");
        return { result: "failed" };
      }
    },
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
