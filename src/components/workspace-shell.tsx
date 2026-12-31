import { type ReactNode, Suspense } from "react";
import { approvalCount } from "@/domain/approvals";
import { WORKS_IN_REPORTS } from "@/domain/navigation";
import type { Person } from "@/domain/people";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";
import { AppShell } from "./app-shell";

async function Waiting({ person }: { person: Person }) {
  const { files } = await listFiles(database(), person);
  const count = approvalCount(person.role, files);
  if (!count) return null;
  return (
    <span className="ml-auto rounded-full bg-brand-soft px-2 text-sm font-medium text-brand">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

/** Every page of someone who is signed in. The menu says how much waits for their yes. */
export const WorkspaceShell = ({ person, children }: { person: Person; children: ReactNode }) => (
  <AppShell
    person={person}
    waiting={
      WORKS_IN_REPORTS.includes(person.role) && (
        <Suspense fallback={null}>
          <Waiting person={person} />
        </Suspense>
      )
    }
  >
    {children}
  </AppShell>
);
