import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

test.each([".env.web", ".env.worker"])("git ignores %s", (file) => {
  expect(spawnSync("git", ["check-ignore", "--quiet", file]).status).toBe(0);
  expect(spawnSync("git", ["ls-files", file], { encoding: "utf8" }).stdout).toBe("");
});
