import Link from "next/link";
import type { ReactNode } from "react";
import { HOME } from "@/domain/navigation";
import { formatDate } from "@/domain/dates";
import { factSections } from "@/domain/fact-list";
import { showValue } from "@/domain/labels";
import { AGENT_NAMES } from "@/domain/people";
import { describeEvent } from "@/domain/record";
import { type FileView, type FullView, isClaimantKey } from "@/domain/views";
import { formatMoment } from "@/domain/working-time";
import type { AuditLine } from "@/server/files/read";
import { StatusBadge } from "../status-badge";
import { Badge } from "../ui/badge";
import { EnterFacts, ShowNames } from "./forms";
import { SourceLink } from "./source";
import { Sources } from "./sources";

export function Section({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid content-start gap-3">
      <h2 id={id} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Closed until someone wants it, so the page starts with what needs attention. */
export function More({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="border-t border-line py-3">
      <summary className="min-h-6 cursor-pointer font-medium">{title}</summary>
      <div className="grid gap-4 pt-4">{children}</div>
    </details>
  );
}

export function FileHeader({ file, back = HOME.assistant, backTo = "/", line, badge }: { file: FileView; back?: string; backTo?: string; line?: string | undefined; badge?: ReactNode }) {
  const people = [file.people.assistant, file.people.underwriter, file.people.senior].filter((name) => name !== null).join(", ");
  return (
    <header className="grid gap-2">
      <Link href={backTo} className="inline-flex min-h-6 items-center justify-self-start text-sm text-brand underline underline-offset-4">
        Back to {back.toLowerCase()}
      </Link>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold wrap-anywhere">{file.insuredName ?? file.reference}</h1>
        {badge ?? <StatusBadge status={file.status} />}
      </div>
      {line && <p>{line}</p>}
      <p className="text-sm text-ink-muted">
        {file.insuredName && `${file.reference} · `}Reply due {formatDate(file.deadline)}
        {file.urgent && <strong className="font-medium text-warn"> · Urgent</strong>} · Assigned to {people || "nobody yet"}
      </p>
    </header>
  );
}

/** Where the preparation came from, when it wasn't a live run of the agents. */
export function HowPrepared({ file }: { file: FullView }) {
  if (file.status === "received" || file.status === "preparing") return null;
  return (
    <>
      {file.byHand && (
        <p>
          <Badge tone="warn">Prepared by hand</Badge>
        </p>
      )}
      {file.reading?.recordedAt && !file.byHand && (
        <p className="text-sm text-ink-muted">
          The AI worked on this sample on {formatMoment(file.reading.recordedAt)}. Its real answers were saved and are used again here. The
          checks ran just now.
        </p>
      )}
    </>
  );
}

export function Facts({ file }: { file: FullView }) {
  const canCorrect = file.actions.includes("correct_fact");
  const sections = factSections(file.facts);
  if (!sections.length) return <p className="text-ink-muted">No facts yet.</p>;
  return (
    <div className="grid gap-4">
      {sections.map(({ title, lines }, index) => (
        <details key={title} open={index === 0 || lines.some(({ state }) => state === "disputed")} className="border-t border-line pt-3">
          <summary className="min-h-6 cursor-pointer">
            <span className="font-medium">{title}</span> <span className="text-sm text-ink-muted">({lines.length} facts)</span>
          </summary>
          <dl className="mt-2 divide-y divide-line border-t border-line text-sm">
            {lines.map((line) => (
              <div key={line.key} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
                <dt className="w-44 shrink-0 text-ink-muted">{line.label}</dt>
                <dd className="grid min-w-0 flex-1 basis-60 gap-1">
                  <span className={line.state === "disputed" ? "font-medium text-warn" : "font-medium wrap-anywhere"}>{line.value}</span>
                  <span className="flex flex-wrap gap-x-4">
                    <Sources file={file} sources={line.sources} />
                  </span>
                  {line.others.map(({ value, sources }) => (
                    <span key={value} className="flex flex-wrap gap-x-4">
                      <span>{line.state === "disputed" ? value : `Not used: ${value}`}</span>
                      <Sources file={file} sources={sources} />
                    </span>
                  ))}
                </dd>
                {canCorrect && !isClaimantKey(line.key) && (
                  <dd>
                    <EnterFacts file={file} keys={[line.key]} label="Change" title={`Change ${line.label.toLowerCase()}`} name={`Change ${line.label.toLowerCase()}, ${title.toLowerCase()}`} />
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </details>
      ))}
      {file.actions.includes("reveal_names") && file.facts.some(({ key }) => isClaimantKey(key)) && <ShowNames file={file} />}
    </div>
  );
}

export function Documents({ file }: { file: FullView }) {
  if (!file.documents.length) return <p className="text-ink-muted">No documents came with this submission.</p>;
  return (
    <ul className="grid gap-3">
      {file.documents.map(({ id, number, name, replaced, problem, notes }) => (
        <li key={id} className="grid gap-1">
          <span className="flex flex-wrap items-center gap-x-3">
            {problem ? <span className="wrap-anywhere">{name}</span> : <SourceLink fileId={file.id} source={`D${number}`} label={name} />}
            {replaced && <Badge tone="neutral">Replaced by a newer copy</Badge>}
            {problem && <Badge tone="bad">Couldn&apos;t be read</Badge>}
          </span>
          {[problem, ...notes].filter(Boolean).map((note) => (
            <span key={note} className="text-sm text-ink-muted">
              {note}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function Conversation({ file }: { file: FullView }) {
  const messages = [
    ...file.emails
      .filter(({ status }) => status === "sent" || status === "received")
      .map(({ id, from, subject, text, at, status }) => ({ id, title: status === "sent" ? "We wrote to the broker" : `${from} wrote to us`, subject, text, at })),
    ...file.notes.map(({ id, kind, by, text, at }) => ({ id, title: `${kind === "phone" ? "Phone note" : "Note"} by ${by}`, subject: null, text, at })),
  ].toSorted((a, b) => a.at.localeCompare(b.at));
  if (!messages.length) return <p className="text-ink-muted">Nothing yet.</p>;
  return (
    <ol className="grid gap-4">
      {messages.map(({ id, title, subject, text, at }) => (
        <li key={id} className="grid gap-1 border-l-2 border-line pl-4">
          <p className="font-medium">{title}</p>
          <p className="text-sm text-ink-muted">
            {formatMoment(at)}
            {subject && ` · ${subject}`}
          </p>
          <p className="max-w-prose text-sm whitespace-pre-line wrap-anywhere">{text}</p>
        </li>
      ))}
    </ol>
  );
}

/** Things the Reader wasn't sure of. A person should look, but they don't stop the file. */
export function Noticed({ file }: { file: FullView }) {
  const { reading } = file;
  if (!reading || file.byHand) return null;
  const { unclear, instructions } = reading;
  if (!unclear.length && !instructions.length) return null;
  return (
    <Section title="Worth a look" id="noticed">
      <ul className="grid gap-2">
        {instructions.map(({ source, text }) => (
          <li key={source}>
            A document contains text that tries to tell the AI what to do. It was ignored: “{text}”{" "}
            <Sources file={file} sources={[source]} />
          </li>
        ))}
        {unclear.map(({ source, text }) => (
          <li key={source}>
            {text} <Sources file={file} sources={[source]} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

const changed = (details: AuditLine["details"]) =>
  (Array.isArray((details as { facts?: unknown }).facts) ? (details as { facts: { key: string }[] }).facts : []).filter(({ key }) => key);

/** The record keeps "agent:analyst". */
const agentName = (actor: string) => `${AGENT_NAMES[actor.replace("agent:", "")] ?? actor} (AI agent)`;

export function Timeline({ lines }: { lines: readonly AuditLine[] }) {
  return (
    <ol className="grid gap-3">
      {lines.map(({ position, at, event, actorName, actorKind, details }) => {
        const { title, note } = describeEvent(event, details as Record<string, unknown>);
        const facts = event === "fact.corrected" ? changed(details) : [];
        return (
          <li key={position} className="grid gap-0.5 border-l-2 border-line pl-4 text-sm">
            <p className="font-medium">{title}</p>
            <p className="text-ink-muted">
              {formatMoment(at)} · {actorKind === "agent" ? agentName(actorName) : actorName}
            </p>
            {note && <p className="max-w-prose whitespace-pre-line wrap-anywhere">{note}</p>}
            {facts.map((fact) => {
              const { key, after } = fact as { key: string; after?: unknown };
              return typeof after === "string" || typeof after === "number" ? <p key={key}>{showValue(key, after)}</p> : null;
            })}
          </li>
        );
      })}
    </ol>
  );
}
