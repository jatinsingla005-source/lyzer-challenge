import { readEnv, type WorkerEnv } from "@/server/env/read";
import { log } from "@/server/log";
import { startWorker } from "./worker";

function readSettings(): WorkerEnv {
  try {
    return readEnv("worker", process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "The worker's settings couldn't be read.");
    process.exit(1);
  }
}

const settings = readSettings();

try {
  const worker = await startWorker({ databaseUrl: settings.DATABASE_URL });

  const stop = async () => {
    try {
      await worker.stop();
      process.exit(0);
    } catch (error) {
      log.error("The worker didn't stop cleanly", error);
      process.exit(1);
    }
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} catch (error) {
  log.error("The worker couldn't start", error);
  process.exit(1);
}
