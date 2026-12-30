import { expect, it } from "vitest";
import { backupHealth, workerHealth } from "@/domain/health";

it.each([
  [null, "never-started"],
  [0, "ok"],
  [60, "ok"],
  [60.1, "stopped"],
])("a heartbeat %s seconds old means %s", (age, expected) => {
  expect(workerHealth(age)).toBe(expected);
});

it.each([
  [null, "none"],
  [30 * 3_600, "ok"],
  [30 * 3_600 + 1, "late"],
])("a backup %s seconds old is %s", (age, expected) => {
  expect(backupHealth(age)).toBe(expected);
});
