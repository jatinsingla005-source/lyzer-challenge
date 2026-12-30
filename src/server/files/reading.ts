import { and, desc, eq, isNull } from "drizzle-orm";
import { type Ask, RUN_TIME_LIMIT_MS, type Usage } from "@/agents/llm";
import type { Step } from "@/agents/loop";
import { hashOf, type ReaderSettings, type ReadingResult, readSubmission } from "@/agents/reader";
import { READER_PROMPT_VERSION } from "@/agents/reader/prompt";
import { mergeFacts } from "@/domain/merging";
import { isClaimantKey } from "@/domain/views";
import { parseFile } from "@/parser";
import { problemText } from "@/parser/types";
import type { Database, Transaction } from "@/server/database/client";
import { agentRuns, documentLines, documents, facts, resolutions, submissions } from "@/server/database/schema";
import type { PreparationJob } from "@/server/jobs/preparation";
import { checkReaderLimits, closeLeftovers, endingOf, finishRun, OutOfDate, type Spending, startRun, watch } from "./agent-runs";
import { type AnalysisService, conclude } from "./analysis";
import { lockFile, type Submission } from "./change";
import { materialOf } from "./material";
import { applyRules, isCurrent } from "./preparation";

/** A real reply from the model, kept so the demo's own files don't cost money each time. */
export interface RecordedReading {
  hash: string;
  recordedAt: string;
  model: string;
  effort: ReaderSettings["effort"];
  promptVersion: string;
  outputs: unknown[];
  usage: Usage;
}

export interface ReaderService extends Spending {
  ask: Ask;
  settings: ReaderSettings;
  /** The agents that work after the Reader. Without them a file still gets its facts and rule results. */
  analysis?: AnalysisService;
  recorded?: ReadonlyMap<string, RecordedReading>;
  /** How often to check whether something newer has arrived. */
  pollMs?: number;
}

/** Reads each document once and keeps its lines. The file itself is never changed. */
async function parseNewDocuments(db: Database, file: Submission): Promise<void> {
  const unread = await db
    .select({ id: documents.id, name: documents.name, content: documents.content })
    .from(documents)
    .where(
      and(
        eq(documents.workspaceId, file.workspaceId),
        eq(documents.submissionId, file.id),
        isNull(documents.readAt),
        isNull(documents.replacedBy),
      ),
    );
  for (const { id, name, content } of unread) {
    const parsed = await parseFile(name, content);
    await db.transaction(async (tx) => {
      const [marked] = await tx
        .update(documents)
        .set({
          readAt: new Date(),
          ...(parsed.ok
            ? { notes: parsed.notes }
            : { problem: { kind: parsed.problem, text: problemText(name, parsed.problem, parsed.found) } }),
        })
        .where(and(eq(documents.workspaceId, file.workspaceId), eq(documents.id, id), isNull(documents.readAt)))
        .returning({ id: documents.id });
      if (!marked || !parsed.ok) return;
      const rows = parsed.lines.map((line, position) => ({ ...line, workspaceId: file.workspaceId, documentId: id, position }));
      for (let start = 0; start < rows.length; start += 1_000) await tx.insert(documentLines).values(rows.slice(start, start + 1_000));
    });
  }
}

/** Gives back the recorded replies in order. Every check on them still runs. */
function replay({ outputs }: RecordedReading): Ask {
  let next = 0;
  return async ({ schema }) => ({
    output: schema.parse(outputs[next++]),
    usage: { inputTokens: 0, outputTokens: 0 },
    message: { role: "assistant", content: "recorded" },
  });
}

const count = (total: number, one: string, many = `${one}s`) => `${total} ${total === 1 ? one : many}`;

function stepsOf({ facts: found, settled, findings }: ReadingResult, read: { documents: number; emails: number; notes: number }, durationMs: number): Step[] {
  const sources = [
    ...(read.documents ? [count(read.documents, "document")] : []),
    count(read.emails, "email"),
    ...(read.notes ? [count(read.notes, "phone note")] : []),
  ];
  const last = sources.pop()!;
  const { rejected, unclear, instructions } = findings;
  return [
    { title: `Read ${sources.length ? `${sources.join(", ")} and ${last}` : last}`, durationMs },
    { title: `Found ${count(found.length, "fact")} and checked each one against the line it came from` },
    ...(rejected.length ? [{ title: `Left out ${rejected.length} that couldn't be found where the AI said`, details: rejected }] : []),
    ...(settled.length ? [{ title: `Used ${count(settled.length, "answer")} from the broker`, details: settled.map(({ key }) => key) }] : []),
    ...(unclear.length ? [{ title: `Noted ${count(unclear.length, "thing")} that ${unclear.length === 1 ? "isn't" : "aren't"} clear`, details: unclear }] : []),
    ...(instructions.length
      ? [{ title: `Ignored ${count(instructions.length, "instruction")} hidden in the documents`, details: instructions }]
      : []),
  ];
}

async function saveReading(tx: Transaction, file: Submission, { facts: read, settled }: ReadingResult): Promise<void> {
  const here = and(eq(facts.workspaceId, file.workspaceId), eq(facts.submissionId, file.id), eq(facts.preparation, file.preparation));
  const before = await tx.select().from(facts).where(here);
  const earlier = await tx
    .select()
    .from(resolutions)
    .where(and(eq(resolutions.workspaceId, file.workspaceId), eq(resolutions.submissionId, file.id)));
  const merged = mergeFacts(
    before.map(({ key, values, accepted, status, correctedBy, reason }) => ({ key, values, accepted, status, correctedBy, reason })),
    read,
    (key, value) => earlier.some((each) => each.settledBy && each.factKey === key && each.value === value),
  );
  await tx.delete(facts).where(here);
  if (merged.length) {
    await tx.insert(facts).values(
      merged.map((fact) => ({ ...fact, workspaceId: file.workspaceId, submissionId: file.id, preparation: file.preparation })),
    );
  }
  const answers = settled.filter(
    ({ key, value }) => !isClaimantKey(key) && !earlier.some((each) => !each.settledBy && each.factKey === key && each.value === value),
  );
  if (answers.length) {
    await tx.insert(resolutions).values(
      answers.map(({ key, value, sources }) => ({
        workspaceId: file.workspaceId,
        submissionId: file.id,
        factKey: key,
        value,
        source: sources.join(", "),
        settledBy: null,
        reason: sources[0]!.startsWith("N") ? "The broker's answer by phone." : "The broker's answer by email.",
      })),
    );
  }
}

/**
 * The worker's job: open new documents, have the Reader copy out the facts, check them, then run
 * the rules and the other agents. Running it twice, or after the file moved on, changes nothing.
 */
export async function prepareFile(db: Database, job: PreparationJob, reader: ReaderService): Promise<"prepared" | "out_of_date"> {
  const { workspaceId, submissionId } = job;
  const load = async () => {
    const [file] = await db.select().from(submissions).where(and(eq(submissions.workspaceId, workspaceId), eq(submissions.id, submissionId)));
    return file && isCurrent(file, job) ? file : undefined;
  };
  const file = await load();
  if (!file) return "out_of_date";
  await parseNewDocuments(db, file);
  await closeLeftovers(db, file);
  if (file.byHand) return applyRules(db, job);

  const material = await materialOf(db, file);
  const { settings } = reader;
  const inputHash = hashOf(material, settings);
  const [last] = await db
    .select({ inputHash: agentRuns.inputHash })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.workspaceId, workspaceId),
        eq(agentRuns.submissionId, submissionId),
        eq(agentRuns.agent, "reader"),
        eq(agentRuns.status, "finished"),
      ),
    )
    .orderBy(desc(agentRuns.startedAt))
    .limit(1);
  // Nothing new to read, so the facts from the round before still stand.
  if (last?.inputHash === inputHash) return conclude(db, job, reader);

  const recorded = reader.recorded?.get(inputHash);
  if (!recorded) await checkReaderLimits(db, file, reader);
  const run = await startRun(db, file, {
    agent: "reader",
    ...settings,
    promptVersion: READER_PROMPT_VERSION,
    inputHash,
    recordedAt: recorded ? new Date(recorded.recordedAt) : null,
  });
  const watching = watch(async () => (await load()) !== undefined, { pollMs: reader.pollMs, limitMs: RUN_TIME_LIMIT_MS });
  let result: ReadingResult;
  const started = Date.now();
  try {
    result = await readSubmission(material, recorded ? replay(recorded) : reader.ask, settings, watching.signal);
  } catch (cause) {
    const { error, ...ending } = endingOf(cause, watching, watching.signal);
    await finishRun(db, run, ending);
    if (error instanceof OutOfDate) return "out_of_date";
    throw error;
  } finally {
    watching.end();
  }

  const saved = await db.transaction(async (tx) => {
    const latest = await lockFile(tx, workspaceId, submissionId);
    const { usage, findings } = result;
    if (!isCurrent(latest, job)) {
      await finishRun(tx, run, { status: "stopped", usage, problem: "Something newer arrived." });
      return false;
    }
    await saveReading(tx, latest, result);
    const read = { documents: material.documents.length, emails: material.emails.length, notes: material.notes.length };
    await finishRun(tx, run, { status: "finished", usage, result: findings, steps: stepsOf(result, read, recorded ? 0 : Date.now() - started) });
    return true;
  });
  return saved ? conclude(db, job, reader) : "out_of_date";
}
