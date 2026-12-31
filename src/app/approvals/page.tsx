import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AssistantApprovals, DecisionApprovals } from "@/components/approvals";
import { ListLoading } from "@/components/ui/states";
import { WorkspaceShell } from "@/components/workspace-shell";
import { WORKS_IN_REPORTS } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";

export const metadata: Metadata = { title: "Approvals" };

async function Waiting({ person }: { person: Person }) {
  const queue = await listFiles(database(), person);
  return person.role === "assistant" ? <AssistantApprovals queue={queue} /> : <DecisionApprovals queue={queue} />;
}

export default async function ApprovalsPage() {
  const person = await viewer();
  if (!person || !WORKS_IN_REPORTS.includes(person.role)) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <Suspense fallback={<ListLoading />}>
        <Waiting person={person} />
      </Suspense>
    </WorkspaceShell>
  );
}
