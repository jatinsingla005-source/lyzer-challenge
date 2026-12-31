import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { People } from "@/components/people";
import { ListPage } from "@/components/queue";
import { ListLoading } from "@/components/ui/states";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listPeople } from "@/server/people/manage";

export const metadata: Metadata = { title: "People" };

const Everyone = async ({ person }: { person: Person }) => (
  <People
    {...(await listPeople(database(), person))}
    youId={person.id}
    canManage={can(person, "manage_people").allowed === true}
    canApprove={can(person, "approve_access_change").allowed === true}
  />
);

export default async function PeoplePage() {
  const person = await viewer();
  if (!person) redirect("/");
  if (can(person, "see_people").allowed !== true) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <ListPage title="People">
        <p className="max-w-prose">Who can sign in, what they can do, and how much work they have. You can&apos;t invite new people in this version.</p>
        <Suspense fallback={<ListLoading />}>
          <Everyone person={person} />
        </Suspense>
      </ListPage>
    </WorkspaceShell>
  );
}
