import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ExportRecord } from "@/components/export-record";
import { FileHeader, Section, Timeline } from "@/components/file/parts";
import { can } from "@/domain/permissions";
import { checkChain } from "@/server/audit";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { readAudit, readFile } from "@/server/files/read";
import { Problem } from "@/server/problems";

export const metadata: Metadata = { title: "Record" };

export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const person = await viewer();
  // Everyone else reads a file's record on the file itself.
  if (person?.role !== "compliance_lead" && person?.role !== "chief_underwriting_officer") redirect("/");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = database();
  const read = async () => ({ file: await readFile(db, person, id), lines: await readAudit(db, person, id) });
  const { file, lines } = await read().catch((error: unknown) => {
    if (error instanceof Problem && error.code !== "unavailable") notFound();
    throw error;
  });
  const { intact, events } = await checkChain(db, person.workspaceId);
  return (
    <WorkspaceShell person={person}>
      <div className="grid gap-8">
        <FileHeader
          file={file}
          back="Records"
          backTo={person.role === "compliance_lead" ? "/records" : "/"}
          line={file.level === "full" ? file.brokerFirm : undefined}
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <p className={intact ? "font-medium text-good" : "font-medium text-bad"}>
              {intact ? "Nothing in the record has been changed or removed." : "The record doesn't add up. Part of it may have been changed or removed."}
            </p>
            <p className="max-w-prose text-sm text-ink-muted">
              Each entry is sealed to the one before it. We checked all {events.toLocaleString("en-US")} of the team&apos;s entries just now.
            </p>
            <Link href={`/submissions/${id}`} className="inline-flex min-h-6 items-center justify-self-start text-brand underline underline-offset-4">
              Open the submission
            </Link>
          </div>
          {can(person, "export_audit").allowed !== false && <ExportRecord id={id} reference={file.reference} />}
        </div>
        <Section title={lines.length === 1 ? "1 entry" : `${lines.length} entries, oldest first`} id="record">
          <Timeline lines={lines} />
        </Section>
      </div>
    </WorkspaceShell>
  );
}
