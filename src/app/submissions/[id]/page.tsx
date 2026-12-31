import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { WorkspaceShell } from "@/components/workspace-shell";
import { HandOn } from "@/components/demo";
import { FileHeader } from "@/components/file/parts";
import { AssistantPanel } from "@/components/report/assistant-panel";
import { DecisionBar, DecisionPanel, isDeciding } from "@/components/report/decision-panel";
import { ReportPage } from "@/components/report/page";
import { holderOf } from "@/domain/handover";
import { HOME } from "@/domain/navigation";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { DEMO_CAST, inDemo } from "@/server/demo/cast";
import { readAudit, readFile } from "@/server/files/read";
import { Problem } from "@/server/problems";

export const metadata: Metadata = { title: "Report" };

export default async function FilePage({ params }: { params: Promise<{ id: string }> }) {
  const person = await viewer();
  if (!person) redirect("/");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const file = await readFile(database(), person, id).catch((error: unknown) => {
    // A file someone may not see looks the same as one that doesn't exist.
    if (error instanceof Problem && error.code === "hidden") notFound();
    throw error;
  });
  const record = file.level === "full" && file.actions.includes("read_audit") ? await readAudit(database(), person, id) : null;
  const holder = holderOf(file.status);
  const next = inDemo() && holder !== person.role && ["assistant", "underwriter", "senior_underwriter"].includes(person.role) ? holder : null;
  const handOn = next && <HandOn role={next} name={DEMO_CAST[next].name} />;
  return (
    <WorkspaceShell person={person}>
      {file.level === "status" ? (
        <div className="grid gap-6">
          <FileHeader file={file} back={HOME[person.role]} />
          <p>You can see where this file is, but not what&apos;s in it.</p>
        </div>
      ) : person.role === "assistant" ? (
        <ReportPage
          file={file}
          record={record}
          listMissing={holder !== "assistant"}
          panel={<AssistantPanel file={file} record={record} signedBy={person.name} next={handOn} />}
        />
      ) : (
        <ReportPage
          file={file}
          record={record}
          panel={<DecisionPanel file={file} record={record} signedBy={person.name} next={handOn} />}
          bar={isDeciding(file) && <DecisionBar file={file} signedBy={person.name} />}
        />
      )}
    </WorkspaceShell>
  );
}
