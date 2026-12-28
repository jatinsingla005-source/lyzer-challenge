import { expect, test } from "vitest";
import { describeHealth, workerStatus } from "@/domain/health";

test("a worker with a recent heartbeat is up", () => {
  expect(workerStatus(5)).toBe("up");
});

test("a worker is down once it has missed three heartbeats", () => {
  expect(workerStatus(30)).toBe("up");
  expect(workerStatus(31)).toBe("down");
});

test("a worker that has never reported is down", () => {
  expect(workerStatus(null)).toBe("down");
});

test.each([
  ["up", "up", "ok"],
  ["up", "down", "degraded"],
  ["down", "unknown", "down"],
] as const)("database %s and worker %s is %s overall", (database, worker, expected) => {
  expect(describeHealth(database, worker)).toBe(expected);
});
