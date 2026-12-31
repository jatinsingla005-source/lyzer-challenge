import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ListPage } from "@/components/queue";
import { ResultsView } from "@/components/results";
import { ListLoading } from "@/components/ui/states";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { loadQuality, loadRuns } from "@/evals/load";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { teamResults } from "@/server/results";

export const metadata: Metadata = { title: "Results" };

const Measured = async ({ person }: { person: Person }) => <ResultsView results={await teamResults(database(), person)} runs={loadRuns()} quality={loadQuality().at(-1)} />;

export default async function ResultsPage() {
  const person = await viewer();
  if (!person) redirect("/");
  if (can(person, "see_results").allowed !== true) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <ListPage title="Results">
        <Suspense fallback={<ListLoading />}>
          <Measured person={person} />
        </Suspense>
      </ListPage>
    </WorkspaceShell>
  );
}
