import { spawn, type ChildProcess } from "node:child_process";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createJobClient, type JobClient } from "@/server/jobs/client";
import { addTestJob, readTestJob, testJobQueue } from "@/server/jobs/test-job";
import { startWorker, type RunningWorker } from "@/worker/worker";
import { testDatabaseUrl, testSettings } from "../support/test-settings";

let web: JobClient;
let worker: RunningWorker | undefined;
let child: ChildProcess | undefined;

beforeEach(async () => {
  web = createJobClient(testDatabaseUrl);
  await web.start();
  await web.deleteAllJobs(testJobQueue);
});

afterEach(async () => {
  await worker?.stop();
  worker = undefined;
  child?.kill("SIGKILL");
  child = undefined;
  await web.stop({ graceful: false });
});

async function addJob(): Promise<string> {
  const id = await addTestJob(web);
  if (id === null) throw new Error("The test job was not added.");
  return id;
}

async function waitForState(id: string, state: string): Promise<void> {
  await vi.waitFor(async () => expect((await readTestJob(web, id))?.state).toBe(state), {
    timeout: 15_000,
    interval: 100,
  });
}

function runWorkerProcess(env: Record<string, string>) {
  const started = spawn(process.execPath, ["--import", "tsx", "src/worker/main.ts"], {
    env: { PATH: process.env.PATH, NODE_ENV: "test", ...env },
  });
  child = started;
  let output = "";
  started.stdout.on("data", (chunk) => (output += String(chunk)));
  started.stderr.on("data", (chunk) => (output += String(chunk)));
  const exited = new Promise<number | null>((resolve) => started.on("exit", (code) => resolve(code)));
  return { process: started, exited, output: () => output };
}

test("a job added by the web app is completed by the worker process, which stops cleanly", async () => {
  const id = await addJob();
  const running = runWorkerProcess({
    DATABASE_URL: testSettings.DATABASE_URL,
    APP_URL: testSettings.APP_URL,
  });
  await waitForState(id, "completed");
  running.process.kill("SIGTERM");
  expect(await running.exited).toBe(0);
});

test("the worker refuses to start without a variable it needs, and names it", async () => {
  const running = runWorkerProcess({ APP_URL: testSettings.APP_URL });
  expect(await running.exited).toBe(1);
  expect(running.output()).toContain("DATABASE_URL is missing");
});

test("only one test job is accepted at a time", async () => {
  expect(await addTestJob(web)).not.toBeNull();
  expect(await addTestJob(web)).toBeNull();
});

test("a stopping worker finishes the job it is doing", async () => {
  let finish = () => {};
  const id = await addJob();
  worker = await startWorker({
    databaseUrl: testDatabaseUrl,
    runTestJob: () => new Promise<void>((resolve) => (finish = resolve)),
  });
  await waitForState(id, "active");
  const stopping = worker.stop();
  finish();
  await stopping;
  expect((await readTestJob(web, id))?.state).toBe("completed");
});

test("a stopping worker hands back a job it can't finish in time", async () => {
  const id = await addJob();
  worker = await startWorker({
    databaseUrl: testDatabaseUrl,
    stopTimeoutMs: 1_000,
    runTestJob: () => new Promise<void>(() => {}),
  });
  await waitForState(id, "active");
  await worker.stop();
  expect((await readTestJob(web, id))?.state).toBe("retry");

  worker = await startWorker({ databaseUrl: testDatabaseUrl });
  await waitForState(id, "completed");
});
