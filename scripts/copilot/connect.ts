import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CopilotClient, RequestCheck } from "@/evals/copilot";

interface Sdk {
  CopilotClient: new (options: Record<string, unknown>) => CopilotClient & {
    start(): Promise<void>;
    stop(): Promise<unknown>;
    getAuthStatus(): Promise<{ isAuthenticated: boolean; login?: string }>;
  };
  CopilotRequestHandler: new () => { sendRequest(request: Request, context: unknown): Promise<Response> };
}

/**
 * Starts GitHub Copilot with the sign-in already on this computer. It works in an empty folder, with
 * none of this repository's files, settings or keys, so the agents can't see the known answers.
 */
export async function connectCopilot(check: RequestCheck): Promise<{ client: CopilotClient; stop: () => Promise<void> }> {
  // Held in a variable because it's installed separately, and the checks must pass without it.
  const name = "@github/copilot-sdk";
  const { CopilotClient, CopilotRequestHandler } = (await import(name).catch(() => {
    throw new Error("Install the Copilot SDK first: npm ci --prefix scripts/copilot");
  })) as Sdk;

  class Checked extends CopilotRequestHandler {
    override async sendRequest(request: Request, context: unknown): Promise<Response> {
      const text = request.method === "POST" ? await request.clone().text() : "";
      if (!text.includes('"messages"')) return super.sendRequest(request, context);
      const headers = new Headers(request.headers);
      headers.delete("content-length");
      const body = JSON.stringify(check.corrected(JSON.parse(text)));
      return super.sendRequest(new Request(request.url, { method: "POST", headers, body }), context);
    }
  }

  const folder = mkdtempSync(path.join(tmpdir(), "ledger-copilot-"));
  const { PATH, HOME, USER, TMPDIR } = process.env;
  const client = new CopilotClient({
    mode: "empty",
    baseDirectory: path.join(folder, "settings"),
    workingDirectory: folder,
    useLoggedInUser: true,
    env: { PATH, HOME, USER, TMPDIR },
    logLevel: "error",
    requestHandler: new Checked(),
  });
  const stop = async () => {
    await client.stop();
    rmSync(folder, { recursive: true, force: true });
  };
  try {
    await client.start();
    const { isAuthenticated, login } = await client.getAuthStatus();
    if (!isAuthenticated) throw new Error("Sign in to GitHub Copilot on this computer first.");
    console.log(`Using GitHub Copilot as ${login}.`);
  } catch (error) {
    await stop();
    throw error;
  }
  return { client, stop };
}
