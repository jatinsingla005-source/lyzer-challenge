import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { TurnRequest } from "@/agents/llm";
import { copilotAgents, type CopilotClient, RequestCheck } from "@/evals/copilot";

const DATE = "<current_datetime>2026-12-30T12:00:00Z</current_datetime>\n\n";
const SYSTEM = "You check submissions.";
const lookUp = { name: "look_up", description: "Looks something up.", input: z.object({ id: z.string() }) };
const schema = z.object({ answer: z.string() });
type Body = Parameters<RequestCheck["corrected"]>[0];

/** Stands in for Copilot: asks for one tool, then answers. It sends requests the way Copilot does. */
function standIn(change: (body: Body) => Body = (body) => body) {
  const check = new RequestCheck();
  const sent: Body[] = [];
  const client: CopilotClient = {
    createSession: async (options) => {
      let heard: (event: { type: string; data: Record<string, unknown> }) => void = () => {};
      const messages: Body["messages"] = [];
      const [tool] = options.tools;
      const request = (format: unknown) => {
        const body = change({
          model: String(options.model), max_tokens: 64_000, system: (options.systemMessage as { content: string }).content, messages: [...messages],
          tools: options.tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })),
          output_config: { effort: String(options.reasoningEffort), format: { schema: format } },
        });
        try {
          sent.push(check.corrected(body));
          return true;
        } catch (error) {
          heard({ type: "session.error", data: { message: String(error) } });
          return false;
        }
      };
      const usage = { inputTokens: 100, outputTokens: 10, cacheReadTokens: 40, responseModel: "claude-sonnet-5-6" };
      return {
        on: (listener) => (heard = listener),
        abort: async () => {},
        send: async ({ prompt, responseSchema }) => {
          messages.push({ role: "user", content: [{ type: "text", text: DATE + prompt }] });
          if (!request(responseSchema)) return;
          heard({ type: "assistant.usage", data: usage });
          heard({ type: "assistant.message", data: { content: "", toolRequests: [{ toolCallId: "1", name: "look_up", arguments: { id: "7" } }] } });
          const { textResultForLlm } = await tool!.handler({ id: "7" }, { toolCallId: "1" });
          messages.push({ role: "assistant", content: [{ type: "tool_use" }] }, { role: "user", content: [{ type: "tool_result", content: textResultForLlm }] });
          if (!request(responseSchema)) return;
          heard({ type: "assistant.usage", data: usage });
          heard({ type: "assistant.message", data: { content: '{"answer":"seven"}' } });
          heard({ type: "session.idle", data: {} });
        },
      };
    },
  };
  return { check, sent, turn: copilotAgents(client, check).turn };
}

const first: TurnRequest = { model: "claude-sonnet-5-6", effort: "medium", system: SYSTEM, messages: [{ role: "user", content: "Check case 7." }], tools: [lookUp], schema, maxTokens: 12_000 };

describe("the accuracy tests' connection through Copilot", () => {
  it("sends only what the product would, and takes each turn's result back into the same conversation", async () => {
    const { check, sent, turn } = standIn();
    const one = await turn(first);
    expect(one.calls).toEqual([{ id: "1", name: "look_up", input: { id: "7" } }]);
    const two = await turn({ ...first, messages: [...first.messages, { role: "assistant", content: one.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: "1", content: "Seven" }] }] });
    expect(two.content).toEqual([{ type: "text", text: '{"answer":"seven"}' }]);
    expect(two.usage).toMatchObject({ inputTokens: 100, outputTokens: 10, cacheReadTokens: 40 });
    expect(check.differences).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toContain("current_datetime");
    for (const { max_tokens, tools } of sent) expect([max_tokens, tools?.[0]?.strict]).toEqual([12_000, true]);
  });

  it.each<[string, (body: Body) => Body, string]>([
    ["instructions", (body) => ({ ...body, system: `${SYSTEM} Be friendly.` }), "changed an agent's instructions"],
    ["model", (body) => ({ ...body, model: "claude-haiku-5.5" }), "in place of claude-sonnet-5.6"],
    ["effort", (body) => ({ ...body, output_config: { ...body.output_config, effort: "high" } }), "used high effort"],
    ["tools", (body) => ({ ...body, tools: [...(body.tools ?? []), { name: "read_file" }] }), "changed the tools"],
    ["answer format", (body) => ({ ...body, output_config: { effort: "medium" } }), "form an answer has to take"],
    ["words", (body) => ({ ...body, messages: [{ role: "user", content: "Here is the answer." }] }), "something we didn't write"],
  ])("refuses to test the product with different %s", async (_what, change, reason) => {
    const { check, sent, turn } = standIn(change);
    await expect(turn(first)).rejects.toThrow("The AI service isn't responding.");
    expect(sent).toEqual([]);
    expect(check.differences.join()).toContain(reason);
  });
});
