import { describe, expect, it } from "vitest";
import { assertEnvironment, inspectVariables } from "@/config/environment";

const web = {
  DATABASE_URL: "postgres://localhost/ledger_test",
  AUTH_SECRET: "a".repeat(32),
  APP_URL: "http://localhost:3000",
};

describe("environment variables", () => {
  it("names every missing variable", () => {
    expect(() => assertEnvironment("web", {}, 0)).toThrow(
      /DATABASE_URL is missing[\s\S]*AUTH_SECRET is missing[\s\S]*APP_URL is missing/,
    );
    expect(() => assertEnvironment("web", web, 0)).not.toThrow();
  });

  it("treats an empty value as missing", () => {
    expect(() => assertEnvironment("web", { ...web, APP_URL: "" }, 0)).toThrow("APP_URL is missing");
  });

  it("requires a variable only from the phase that uses it", () => {
    const worker = { DATABASE_URL: web.DATABASE_URL, APP_URL: web.APP_URL };
    expect(() => assertEnvironment("worker", worker, 2)).not.toThrow();
    expect(() => assertEnvironment("worker", worker, 3)).toThrow("ANTHROPIC_API_KEY is missing");
  });

  it("never requires the Claude key on the web service", () => {
    expect(inspectVariables("web", {}, 12).map((state) => state.name)).not.toContain("ANTHROPIC_API_KEY");
  });

  it("explains an invalid value without repeating it", () => {
    const source = { ...web, DATABASE_URL: "mysql://user:hunter2@host/db", AUTH_SECRET: "too-short" };
    let message = "";
    try {
      assertEnvironment("web", source, 0);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("DATABASE_URL must start with postgres://");
    expect(message).toContain("AUTH_SECRET must be at least 32 characters");
    expect(message).not.toMatch(/hunter2|too-short/);
  });
});
