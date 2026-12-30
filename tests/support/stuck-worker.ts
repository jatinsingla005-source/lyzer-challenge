import { requireVariable } from "@/config/environment";
import { startWorker } from "@/worker/run";
import { readerWith } from "./reader";

/** A worker whose model never answers, so a test can kill it in the middle of a job. */
await startWorker(
  requireVariable("DATABASE_URL"),
  readerWith(() => {
    console.log("Reading.");
    return new Promise(() => {});
  }),
);
