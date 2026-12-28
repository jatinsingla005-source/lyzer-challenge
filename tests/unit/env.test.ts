import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readEnv } from "@/server/env/read";
import { variables, variablesNeededBy } from "@/server/env/variables";

const complete = {
  DATABASE_URL: "postgres://user:hunter2@localhost:5432/ledger",
  AUTH_SECRET: "a".repeat(44),
  APP_URL: "http://localhost:3000",
};

describe("startup settings", () => {
  test("the web service accepts a complete set", () => {
    expect(readEnv("web", complete).APP_URL).toBe("http://localhost:3000");
  });

  test.each(["DATABASE_URL", "AUTH_SECRET", "APP_URL"])("names %s when it is missing", (name) => {
    expect(() => readEnv("web", { ...complete, [name]: undefined })).toThrow(`${name} is missing`);
  });

  test("an empty value counts as missing", () => {
    expect(() => readEnv("web", { ...complete, APP_URL: "  " })).toThrow("APP_URL is missing");
  });

  test("names every problem at once", () => {
    expect(() => readEnv("web", {})).toThrow(/DATABASE_URL[^]*AUTH_SECRET[^]*APP_URL/);
  });

  test("the worker isn't asked for the web's session secret", () => {
    expect(() => readEnv("worker", { ...complete, AUTH_SECRET: undefined })).not.toThrow();
  });

  test("variables from later phases aren't required yet", () => {
    expect(variablesNeededBy("worker").map(({ name }) => name)).toEqual(["DATABASE_URL", "APP_URL"]);
  });

  test.each([
    ["DATABASE_URL", "mysql://user:hunter2@localhost/ledger"],
    ["AUTH_SECRET", "hunter2"],
    ["APP_URL", "hunter2.example"],
  ])("rejects an invalid %s without repeating its value", (name, value) => {
    let message = "";
    try {
      readEnv("web", { ...complete, [name]: value });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain(`${name} is not valid`);
    expect(message).not.toContain("hunter2");
  });
});

test(".env.example lists every variable by name, with no values", () => {
  const lines = readFileSync(".env.example", "utf8")
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"));
  expect(lines).toEqual(variables.map(({ name }) => `${name}=`));
});
