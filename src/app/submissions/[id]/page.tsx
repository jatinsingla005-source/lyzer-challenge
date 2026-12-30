import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/components/app-shell";
import { FileHeader } from "@/components/file/parts";
import { PrepareFile } from "@/components/file/prepare";
import { ReviewFile } from "@/components/file/review";
import { HOME } from "@/domain/navigation";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { readAudit, readFile } from "@/server/files/read";
import { Problem } from "@/server/problems";

export const metadata: Metadata = { title: "Submission" };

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
  return (
    <AppShell person={person}>
      {file.level === "status" ? (
        <div className="grid gap-6">
          <FileHeader file={file} back={HOME[person.role]} />
          <p>You can see where this file is, but not what&apos;s in it.</p>
        </div>
      ) : person.role === "assistant" ? (
        <PrepareFile file={file} record={record} signedBy={person.name} />
      ) : (
        <ReviewFile file={file} record={record} signedBy={person.name} back={HOME[person.role]} />
      )}
    </AppShell>
  );
}
