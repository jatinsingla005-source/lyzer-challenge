import { DemoSignIn } from "@/components/account";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AssistantQueue, DecisionQueue, HoldsQueue, RecordsList, StatusQueue } from "@/components/queue";
import { ListLoading } from "@/components/ui/states";
import { product } from "@/config/product";
import { type Person, ROLES, type Role } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";
import { listOtherEmails } from "@/server/files/sorting";
import { waitingForApproval } from "@/server/approvals";
import { DEMO_PEOPLE } from "@/server/workspaces/create";

const DOES: Record<Role, string> = {
  assistant: "Prepares each submission and sends it to an underwriter.",
  underwriter: "Decides submissions up to a $25 million limit.",
  senior_underwriter: "Decides the submissions that are referred up.",
  compliance_lead: "Clears or confirms possible sanctions matches, and checks the record.",
  operations_head: "Manages people and drafts rule changes.",
  chief_underwriting_officer: "Approves rule changes and authority limits.",
};
const PEOPLE = Object.fromEntries(ROLES.map((role) => [role, { name: DEMO_PEOPLE[role].name, does: DOES[role] }])) as Record<
  Role,
  { name: string; does: string }
>;

/** The work that waits for this role. */
async function Home({ person }: { person: Person }) {
  const db = database();
  const queue = await listFiles(db, person);
  switch (person.role) {
    case "assistant":
      return <AssistantQueue queue={queue} emails={await listOtherEmails(db, person)} />;
    case "underwriter":
    case "senior_underwriter":
      return <DecisionQueue role={person.role} queue={queue} />;
    case "compliance_lead":
      return <HoldsQueue queue={queue} />;
    case "operations_head":
      return <StatusQueue queue={queue} />;
    case "chief_underwriting_officer":
      return <RecordsList queue={queue} waiting={await waitingForApproval(db, person)} />;
  }
}

export default async function HomePage() {
  const person = await viewer();
  if (person) {
    return (
      <AppShell person={person}>
        <Suspense fallback={<ListLoading />}>
          <Home person={person} />
        </Suspense>
      </AppShell>
    );
  }
  return (
    <AppShell>
      <div className="grid max-w-prose gap-6">
        <div>
          <h1 className="text-2xl font-semibold">{product.fullName}</h1>
          <p className="text-ink-muted">{product.line}</p>
        </div>
        {process.env.DEMO_MODE === "true" ? (
          <>
            <p>
              Choose who to be. You get your own copy of eight sample submissions, and you can switch role at any time. Every business,
              person and broker in it is invented.
            </p>
            <DemoSignIn people={PEOPLE} />
          </>
        ) : (
          <p>Demo sign-in is switched off on this site.</p>
        )}
      </div>
    </AppShell>
  );
}
