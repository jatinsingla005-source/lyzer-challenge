import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import { UploadForm } from "@/components/upload";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";

export const metadata: Metadata = { title: "New submission" };

export default async function UploadPage() {
  const person = await viewer();
  if (!person) redirect("/");
  if (can(person, "upload_submission").allowed !== true) redirect("/");
  const { files } = await listFiles(database(), person);
  return (
    <WorkspaceShell person={person}>
      <div className="grid gap-6">
        <Link href="/cases" className="inline-flex min-h-6 items-center justify-self-start text-sm text-brand underline-offset-4 hover:underline">
          Back to cases
        </Link>
        <h1 className="text-2xl font-semibold">New submission</h1>
        <UploadForm
          open={files.filter(({ status }) => status === "waiting_for_broker").map(({ id, reference, insuredName }) => ({ id, name: insuredName ?? reference }))}
        />
      </div>
    </WorkspaceShell>
  );
}
