import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { UploadForm } from "@/components/upload";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";

export const metadata: Metadata = { title: "Upload a submission" };

export default async function UploadPage() {
  const person = await viewer();
  if (!person) redirect("/");
  if (can(person, "upload_submission").allowed !== true) redirect("/");
  const { files } = await listFiles(database(), person);
  return (
    <AppShell person={person}>
      <div className="grid gap-6">
        <Link href="/" className="inline-flex min-h-6 items-center justify-self-start text-sm text-brand underline underline-offset-4">
          Back to submissions
        </Link>
        <h1 className="text-2xl font-semibold">Upload a submission</h1>
        <UploadForm
          open={files.filter(({ status }) => status === "waiting_for_broker").map(({ id, reference, insuredName }) => ({ id, name: insuredName ?? reference }))}
        />
      </div>
    </AppShell>
  );
}
