import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Cases } from "@/components/cases";
import { ListLoading } from "@/components/ui/states";
import { WorkspaceShell } from "@/components/workspace-shell";
import { WORKS_IN_REPORTS } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";
import { listOtherEmails } from "@/server/files/sorting";

export const metadata: Metadata = { title: "Cases" };

async function Open({ person, show }: { person: Person; show: string | undefined }) {
  const db = database();
  const emails = can(person, "sort_email").allowed === true ? await listOtherEmails(db, person) : [];
  return <Cases role={person.role} queue={await listFiles(db, person)} emails={emails} show={show} />;
}

export default async function CasesPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const person = await viewer();
  if (!person || !WORKS_IN_REPORTS.includes(person.role)) redirect("/");
  const { show } = await searchParams;
  return (
    <WorkspaceShell person={person}>
      <Suspense fallback={<ListLoading />}>
        <Open person={person} show={typeof show === "string" ? show : undefined} />
      </Suspense>
    </WorkspaceShell>
  );
}
