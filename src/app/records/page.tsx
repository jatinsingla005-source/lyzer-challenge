import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { RecordsList } from "@/components/queue";
import { ListLoading } from "@/components/ui/states";
import type { Person } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";

export const metadata: Metadata = { title: "Records" };

const Files = async ({ person }: { person: Person }) => <RecordsList queue={await listFiles(database(), person)} />;

export default async function RecordsPage() {
  const person = await viewer();
  // Everyone else reads a file's record on the file itself.
  if (person?.role !== "compliance_lead") redirect("/");
  return (
    <WorkspaceShell person={person}>
      <Suspense fallback={<ListLoading />}>
        <Files person={person} />
      </Suspense>
    </WorkspaceShell>
  );
}
