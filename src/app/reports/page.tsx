import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FinishedReports } from "@/components/finished";
import { ListLoading } from "@/components/ui/states";
import { WorkspaceShell } from "@/components/workspace-shell";
import { WORKS_IN_REPORTS } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";

export const metadata: Metadata = { title: "Reports" };

const Finished = async ({ person }: { person: Person }) => <FinishedReports queue={await listFiles(database(), person)} />;

export default async function ReportsPage() {
  const person = await viewer();
  if (!person || !WORKS_IN_REPORTS.includes(person.role)) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <Suspense fallback={<ListLoading />}>
        <Finished person={person} />
      </Suspense>
    </WorkspaceShell>
  );
}
