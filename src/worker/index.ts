import { assertEnvironment, requireVariable } from "@/config/environment";
import { storageFromSettings } from "@/server/backup/storage";
import { readerFromSettings } from "./reader";
import { startWorker } from "./run";

async function main(): Promise<void> {
  assertEnvironment("worker");
  const worker = await startWorker(requireVariable("DATABASE_URL"), readerFromSettings(), storageFromSettings());
  console.log("Worker started.");

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await worker.stop();
    console.log("Worker stopped.");
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "The worker failed to start.");
  process.exit(1);
});
