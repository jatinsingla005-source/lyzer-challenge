import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { reasonFromAdvice } from "@/domain/advice";
import { type FactValue, isFactKey, type ObservedValue, openFacts, readFactValue, sameValue } from "@/domain/facts";
import { LONGEST_FEEDBACK } from "@/domain/feedback";
import { LONGEST_QUESTION } from "@/domain/questions";
import type { Person } from "@/domain/people";
import type { Action } from "@/domain/permissions";
import { factLabel } from "@/domain/labels";
import { isClaimantKey } from "@/domain/views";
import { type PolicySystem, standInPolicySystem } from "@/policy-system";
import type { Database } from "@/server/database/client";
import { acknowledgements, facts, notes, resolutions, users } from "@/server/database/schema";
import { type Mailer, simulatedMailer } from "@/server/mail";
import { Problem } from "@/server/problems";
import { assigneeFor, type FileRole, SLOTS } from "./assignment";
import { type ActionContext, type ActionRequest, actOnFile, CLOSED_BY_COMPLIANCE, currentDecision } from "./change";
import { outcomeEvent, sendToBroker, type SentKind } from "./correspondence";
import { decide, reopen } from "./decisions";
import { requestChange } from "./feedback";
import { askQuestion } from "./questions";
import { syncPolicy } from "./policy";
import { requireKnownSender } from "./sender";
import { splitFile } from "./split";
import { concernsOf, currentFacts, judge, saveResults } from "./preparation";

const words = (max: number) => z.string().trim().min(1, "This can't be empty.").max(max, `Use ${max} characters or fewer.`);
const reason = words(2_000);
const letter = z.strictObject({ emailId: z.uuid().optional(), subject: words(200), text: words(10_000) });
const typedValue = z.union([z.string().max(500), z.number()]);
const nothing = z.strictObject({});

/** What each action needs besides the file, its version and the click's ID. */
export const ACTION_INPUTS = {
  correct_fact: z.strictObject({
    facts: z.array(z.strictObject({ key: z.string(), value: typedValue })).min(1).max(500),
    reason,
  }),
  settle_contradiction: z.strictObject({ key: z.string(), value: typedValue, reason }),
  add_note: z.strictObject({ kind: z.enum(["phone", "message"]), text: words(4_000) }),
  prepare_by_hand: nothing,
  retry: nothing,
  send_email: z.strictObject({ kind: z.enum(["query", "reminder", "complete"]), confirmSender: z.boolean().optional(), ...letter.shape }),
  send_decision_email: letter,
  request_change: z.strictObject({ feedback: words(LONGEST_FEEDBACK) }),
  ask: z.strictObject({ question: words(LONGEST_QUESTION) }),
  send_to_underwriter: z.strictObject({ email: letter.optional(), confirmSender: z.boolean().optional() }),
  split_file: z.strictObject({ documentIds: z.array(z.uuid()).min(1, "Choose at least one document.").max(10) }),
  /** Without a note, the record says how the decision compares with the agent's recommendation. */
  quote: z.strictObject({ reason: reason.optional(), conditions: words(2_000).nullish() }),
  decline: z.strictObject({ reason: reason.optional() }),
  acknowledge_concern: z.strictObject({ recommendationId: z.uuid(), concernId: z.string().min(1).max(100) }),
  reopen: z.strictObject({ reason }),
  clear_match: z.strictObject({ reason }),
  confirm_match: z.strictObject({ reason }),
  refer: z.strictObject({ reason: reason.optional(), email: letter.optional() }),
  ask_for_more: z.strictObject({ questions: words(4_000) }),
  close: z.strictObject({ reason }),
  reassign: z.strictObject({ role: z.enum(Object.keys(SLOTS) as [FileRole, ...FileRole[]]), personId: z.uuid() }),
  reveal_names: nothing,
} as const satisfies Partial<Record<Action, z.ZodType>>;

export type ActionName = keyof typeof ACTION_INPUTS;
type Input<A extends ActionName> = z.output<(typeof ACTION_INPUTS)[A]>;

export interface Services {
  mailer: Mailer;
  policy: PolicySystem;
}
export const defaultServices = (db: Database): Services => ({ mailer: simulatedMailer, policy: standInPolicySystem(db) });

const factRow = ({ file }: ActionContext, key: string) =>
  and(
    eq(facts.workspaceId, file.workspaceId),
    eq(facts.submissionId, file.id),
    eq(facts.preparation, file.preparation),
    eq(facts.key, key),
  );

/** Values for the audit record. Claimant names never go into it. */
const shown = (key: string, value: FactValue | undefined) => (isClaimantKey(key) ? "hidden" : (value ?? null));

async function correctFacts(context: ActionContext, { facts: typed, reason }: Input<"correct_fact">) {
  const book = openFacts(await currentFacts(context.tx, context.file));
  const changes = typed.map(({ key, value }) => {
    if (!isFactKey(key)) throw new Problem("invalid", `"${key}" isn't a fact this product keeps.`);
    const read = readFactValue(key, value);
    if ("problem" in read) throw new Problem("invalid", `${factLabel(key)}: ${read.problem}`);
    return { key, value: read.value };
  });
  if (new Set(changes.map(({ key }) => key)).size < changes.length) throw new Problem("invalid", "Each fact can be entered once.");

  await context.apply({
    event: "fact.corrected",
    move: "facts_changed",
    details: {
      reason,
      facts: changes.map(({ key, value }) => ({ key, before: shown(key, book.value(key)), after: shown(key, value) })),
    },
  });
  // The new round starts with a copy of the facts, so the correction belongs to it alone.
  const { tx, person, file } = context;
  for (const { key, value } of changes) {
    const entered: ObservedValue = { value, sources: [`person:${person.id}`] };
    const correction = { status: "corrected" as const, correctedBy: person.id, reason };
    const known = book.observed(key).length > 0;
    if (known) await tx.update(facts).set({ ...correction, accepted: entered }).where(factRow(context, key));
    else {
      await tx
        .insert(facts)
        .values({ ...correction, workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation, key, values: [entered] })
        .onConflictDoUpdate({ target: [facts.submissionId, facts.preparation, facts.key], set: { ...correction, values: [entered], accepted: null } });
    }
  }
}

async function settle(context: ActionContext, { key, value, reason }: Input<"settle_contradiction">) {
  const fact = (await currentFacts(context.tx, context.file)).find((each) => each.key === key);
  if (!fact || !openFacts([fact]).disputed(key)) throw new Problem("conflict", "The documents don't disagree about this.");
  const read = readFactValue(key, value);
  const accepted = "value" in read ? fact.values.find((seen) => sameValue(seen.value, read.value)) : undefined;
  if (!accepted) throw new Problem("invalid", "Choose one of the values in the documents, or correct the fact instead.");

  await context.apply({
    event: "contradiction.settled",
    move: "facts_changed",
    details: { key, accepted: shown(key, accepted.value), values: fact.values.map((seen) => shown(key, seen.value)), reason },
  });
  const { tx, person, file } = context;
  await tx.update(facts).set({ accepted }).where(factRow(context, key));
  await tx.insert(resolutions).values({
    workspaceId: file.workspaceId,
    submissionId: file.id,
    factKey: key,
    value: accepted.value,
    source: accepted.sources.join(", "),
    settledBy: person.id,
    reason,
  });
}

const writeNote = ({ tx, file, person }: ActionContext, kind: "phone" | "message", text: string) =>
  tx.insert(notes).values({ workspaceId: file.workspaceId, submissionId: file.id, kind, text, writtenBy: person.id });

/** What the broker says by phone is new information, so the file is prepared again with the note as a source. */
async function addNote(context: ActionContext, { kind, text }: Input<"add_note">) {
  await writeNote(context, kind, text);
  const { status } = context.file;
  const changes = kind === "phone" && ["needs_information", "waiting_for_broker", "ready_to_send"].includes(status);
  await context.apply({
    event: "note.added",
    ...(changes ? { move: "facts_changed" as const } : {}),
    restart: kind === "phone" && status === "preparing",
    details: { kind },
  });
}

async function sendEmail(context: ActionContext, { kind, confirmSender, ...letter }: Input<"send_email">, { mailer }: Services) {
  await requireKnownSender(context, confirmSender);
  const { delivered, details } = await sendToBroker(context, mailer, kind, letter);
  const asked = delivered && kind === "query" && context.file.status === "needs_information";
  await context.apply({ event: outcomeEvent(delivered), ...(asked ? { move: "send_query" as const } : {}), details });
  return { delivered };
}

/** An email that goes out with the same click as a move. The move stands even if the email fails. */
async function sendAlong(context: ActionContext, kind: SentKind, email: Input<"refer">["email"], { mailer }: Services) {
  if (!email) return {};
  const { delivered, details } = await sendToBroker(context, mailer, kind, email);
  await context.record(outcomeEvent(delivered), details);
  return { delivered };
}

async function clearMatch({ tx, file, apply }: ActionContext, { reason }: Input<"clear_match">) {
  const { matches } = await judge(tx, file, await currentFacts(tx, file));
  await apply({
    event: "sanctions.cleared",
    move: "clear_match",
    set: { clearedMatches: [...file.clearedMatches, ...matches] },
    details: { matches, reason },
  });
  // Preparation stopped at the match, and more may have arrived since. It carries on from here.
  await apply({ event: "file.preparation_resumed", move: "facts_changed" });
}

async function acknowledge({ tx, person, file, record }: ActionContext, input: Input<"acknowledge_concern">) {
  const { latest: advice } = await concernsOf(tx, file);
  if (advice?.id !== input.recommendationId || !advice.concerns.some(({ id }) => id === input.concernId)) {
    throw new Problem("changed", "These concerns have changed. Check what's new, then try again.");
  }
  await tx
    .insert(acknowledgements)
    .values({ workspaceId: file.workspaceId, acknowledgedBy: person.id, ...input })
    .onConflictDoNothing();
  await record("concern.acknowledged", { concernId: input.concernId });
}

async function reassign({ tx, file, apply }: ActionContext, { role, personId }: Input<"reassign">) {
  const slot = SLOTS[role];
  if (!file[slot]) throw new Problem("conflict", "Nobody in that role has this file yet.");
  const [next] = await tx
    .select({ name: users.name })
    .from(users)
    .where(and(eq(users.workspaceId, file.workspaceId), eq(users.id, personId), eq(users.role, role), eq(users.active, true)))
    .for("share");
  if (!next) throw new Problem("invalid", "Choose an active person in that role.");
  await apply({ event: "file.reassigned", set: { [slot]: personId }, details: { role, from: file[slot], to: personId, name: next.name } });
}

async function revealNames({ tx, file, record }: ActionContext) {
  const names = (await currentFacts(tx, file)).filter(({ key }) => isClaimantKey(key));
  await record("claimant_names.shown", { count: names.length });
  return { names: names.map(({ key, values, accepted }) => ({ key, name: String((accepted ?? values[0])?.value ?? "") })) };
}

const HANDLERS: { [A in ActionName]: (context: ActionContext, input: Input<A>, services: Services) => Promise<object | void> } = {
  correct_fact: correctFacts,
  settle_contradiction: settle,
  add_note: addNote,
  prepare_by_hand: async ({ tx, file, apply }) => {
    // The rules say what's missing, so the assistant starts with a list rather than an empty page.
    const { assessment, set, details } = await saveResults(tx, file);
    // With nothing to ask for, the file runs through the rules once more and carries on by itself.
    const move = assessment.next === "ask_broker" ? "prepare_by_hand" : "retry";
    await apply({ event: "file.prepared_by_hand", move, set: { ...set, byHand: true }, details });
  },
  retry: async ({ apply }) => void (await apply({ event: "file.retried", move: "retry", set: { byHand: false } })),
  send_email: sendEmail,
  send_decision_email: async (context, letter, { mailer }) => {
    const { tx, file, apply } = context;
    const { delivered, details } = await sendToBroker(context, mailer, "decision", letter, (await currentDecision(tx, file))!.id);
    await apply({ event: outcomeEvent(delivered), details });
    return { delivered };
  },
  split_file: splitFile,
  request_change: requestChange,
  ask: askQuestion,
  send_to_underwriter: async (context, { email, confirmSender }, services) => {
    if (email) await requireKnownSender(context, confirmSender);
    const { tx, file, apply } = context;
    const underwriterId = await assigneeFor(tx, file.workspaceId, "underwriter", { current: file.underwriterId });
    await apply({
      event: "file.sent_to_underwriter",
      move: "send_to_underwriter",
      set: { underwriterId, sentAt: new Date() },
      details: { underwriterId },
    });
    return sendAlong(context, "complete", email, services);
  },
  quote: (context, input) => decide(context, "quote", { ...input, conditions: input.conditions ?? null }),
  decline: (context, input) => decide(context, "decline", input),
  acknowledge_concern: acknowledge,
  reopen: (context, { reason }) => reopen(context, reason),
  clear_match: clearMatch,
  confirm_match: async ({ apply }, { reason }) =>
    void (await apply({
      event: "sanctions.confirmed",
      move: "confirm_match",
      set: { closedReason: CLOSED_BY_COMPLIANCE },
      details: { reason },
    })),
  refer: async (context, { reason: note, email }, services) => {
    const { tx, file, person, apply } = context;
    const seniorId = await assigneeFor(tx, file.workspaceId, "senior_underwriter", { current: file.seniorId });
    if (note) await writeNote(context, "message", note);
    const { latest: advice } = await concernsOf(tx, file);
    const reason = note ?? reasonFromAdvice(advice?.recommendation, "refer", person.role);
    await apply({
      event: "file.referred",
      move: "refer",
      set: { seniorId, referredBy: person.id },
      details: { reason, automatic: !note, seniorId, recommendationId: advice?.id ?? null },
    });
    return sendAlong(context, "referred", email, services);
  },
  ask_for_more: async (context, { questions }) => {
    await writeNote(context, "message", questions);
    await context.apply({ event: "file.more_requested", move: "ask_for_more", details: { questions } });
  },
  close: async ({ apply }, { reason }) =>
    void (await apply({ event: "file.closed", move: "close", set: { closedReason: reason }, details: { reason } })),
  reassign,
  reveal_names: revealNames,
};

/** Runs one person's action on one file. Every button that changes a file goes through here. */
export async function performAction<A extends ActionName>(
  db: Database,
  person: Person,
  action: A,
  request: ActionRequest,
  input: Input<A>,
  services: Services = defaultServices(db),
): Promise<object> {
  const result = await actOnFile(db, person, action, request, (context) => HANDLERS[action](context, input, services));
  if (action === "quote" || action === "reopen") {
    // The decision is already saved. If the policy system is down, the worker keeps trying.
    await syncPolicy(db, services.policy, person.workspaceId, request.fileId).catch(() =>
      console.error("The policy system couldn't be reached. The worker will try again."),
    );
  }
  return result ?? {};
}
