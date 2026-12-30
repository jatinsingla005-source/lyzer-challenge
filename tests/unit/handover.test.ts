import { describe, expect, it } from "vitest";
import { handoverOf, holderOf, isNewsForAssistant, type HandoverFile, type HandoverLine } from "@/domain/handover";

const at = (hour: number) => `2026-12-30T${String(hour).padStart(2, "0")}:00:00Z`;
const line = (hour: number, event: string, actorName: string, details: Record<string, unknown> = {}): HandoverLine => ({ at: at(hour), event, actorName, details });
const letter = (hour: number, text: string, status = "received") => ({ id: `e${hour}`, from: "Neil Castellan", text, at: at(hour), status });
const note = (hour: number, text: string, kind = "phone") => ({ id: `n${hour}`, by: "Maya Brooks", text, at: at(hour), kind });
const file = (status: HandoverFile["status"], changes: Partial<HandoverFile> = {}): HandoverFile => ({ status, emails: [letter(1, "The submission")], notes: [], ...changes });

const sent = line(2, "file.sent_to_underwriter", "Maya Brooks");
const asked = line(3, "file.more_requested", "Daniel Reyes", { questions: "When was the roof inspected?" });
const sentAgain = line(6, "file.sent_to_underwriter", "Maya Brooks");

describe("what a person is told when a file reaches them", () => {
  it("says nothing about a file that only moved forward", () => {
    expect(handoverOf(file("ready_to_send"), [])).toBeNull();
    expect(handoverOf(file("with_underwriter"), [sent])).toBeNull();
    expect(handoverOf(file("needs_information"), [])).toBeNull();
  });

  it("S31 gives the assistant the underwriter's question until something answers it", () => {
    expect(handoverOf(file("needs_information"), [sent, asked])).toEqual({ kind: "asked", by: "Daniel Reyes", at: at(3), text: "When was the roof inspected?" });
    expect(handoverOf(file("needs_information", { notes: [note(4, "Last May.")] }), [sent, asked])).toBeNull();
    // Our own note isn't an answer from the broker.
    expect(handoverOf(file("needs_information", { notes: [note(4, "When was the roof inspected?", "message")] }), [sent, asked])).toMatchObject({ kind: "asked" });
  });

  it("S31 gives the underwriter their question back with what the broker said since", () => {
    const answered = file("with_underwriter", { emails: [letter(1, "The submission"), letter(4, "We asked them", "sent"), letter(5, "In May 2025.")], notes: [note(5, "No leaks since.")] });
    expect(handoverOf(answered, [sent, asked, sentAgain])).toEqual({
      kind: "returned",
      question: { by: "Daniel Reyes", at: at(3), text: "When was the roof inspected?" },
      messages: [
        { id: "e5", from: "Neil Castellan", at: at(5), text: "In May 2025." },
        { id: "n5", from: "Phone note by Maya Brooks", at: at(5), text: "No leaks since." },
      ],
    });
  });

  it("tells the underwriter when a file left because the broker wrote again", () => {
    const back = file("with_underwriter", { emails: [letter(1, "The submission"), letter(4, "Here is a corrected schedule.")] });
    expect(handoverOf(back, [sent, sentAgain])).toMatchObject({ kind: "returned", question: null, messages: [{ text: "Here is a corrected schedule." }] });
  });

  it("gives the senior underwriter the reason for the referral", () => {
    const referred = line(3, "file.referred", "Daniel Reyes", { reason: "Above my limit." });
    expect(handoverOf(file("with_senior"), [sent, referred])).toEqual({ kind: "referred", by: "Daniel Reyes", at: at(3), text: "Above my limit." });
    // Reopening is newer than the referral, so the referral isn't why it's here.
    expect(handoverOf(file("with_senior"), [sent, referred, line(4, "decision.recorded", "Ellen Park"), line(5, "decision.reopened", "Ellen Park")])).toBeNull();
  });

  it("S39 shows the decider what the broker wrote after the decision", () => {
    const lines = [sent, line(3, "decision.recorded", "Daniel Reyes")];
    expect(handoverOf(file("decided"), lines)).toBeNull();
    const wrote = file("decided", { emails: [letter(1, "The submission"), letter(4, "The roof has been replaced.")] });
    expect(handoverOf(wrote, lines)).toEqual({ kind: "wrote_again", messages: [{ id: "e4", from: "Neil Castellan", at: at(4), text: "The roof has been replaced." }] });
    // It's still the reason after the file has been reopened.
    expect(handoverOf({ ...wrote, status: "with_underwriter" }, [...lines, line(5, "decision.reopened", "Daniel Reyes")])).toMatchObject({ kind: "returned", question: null });
  });
});

it("knows whose work each status is", () => {
  expect(holderOf("ready_to_send")).toBe("assistant");
  expect(holderOf("needs_information")).toBe("assistant");
  expect(holderOf("with_underwriter")).toBe("underwriter");
  expect(holderOf("with_senior")).toBe("senior_underwriter");
  expect(holderOf("compliance_hold")).toBe("compliance_lead");
  expect(holderOf("preparing")).toBeNull();
  expect(holderOf("decided")).toBeNull();
});

it("counts what comes back to the assistant as news, and not what they just sent", () => {
  expect((["ready_to_send", "needs_information", "decided"] as const).every(isNewsForAssistant)).toBe(true);
  expect((["with_underwriter", "with_senior", "waiting_for_broker"] as const).some(isNewsForAssistant)).toBe(false);
});
