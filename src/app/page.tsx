import { DemoSignIn } from "@/components/account";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { WorkspaceShell } from "@/components/workspace-shell";
import { FillDesk, SeeReports } from "@/components/demo";
import { Decisions } from "@/components/home/decisions";
import { AssistantHome } from "@/components/home/assistant";
import { DecisionQueue, HoldsQueue, RecordsList, StatusQueue } from "@/components/queue";
import { ListLoading } from "@/components/ui/states";
import { product } from "@/config/product";
import type { Person, Role } from "@/domain/people";
import { viewer } from "@/server/auth/page";
import { type Database, database } from "@/server/database/client";
import { listFiles } from "@/server/files/read";
import { listOtherEmails } from "@/server/files/sorting";
import { waitingForApproval } from "@/server/approvals";
import { DEMO_CAST, inDemo } from "@/server/demo/cast";
import { assistantHasStarted } from "@/server/demo/first-visit";

const HINTS: Partial<Record<Role, string>> = {
  senior_underwriter: "In this demo, that's Daniel. Send Benning Hotels to him as Maya, then refer it as Daniel, because it's above his limit.",
  compliance_lead:
    "To see one in this demo, switch to Maya, open Lakefront Self Storage LLC, and change its business name to Tavrin Industrial. That's an invented name on the list.",
};
/** How a visitor can fill an empty list. */
const demoHint = (role: Role) => (inDemo() ? HINTS[role] : undefined);

/** A visitor who starts as the underwriter gets a full desk. One who has been the assistant sends the reports themself. */
async function emptyDesk(db: Database, person: Person) {
  const assistant = DEMO_CAST.assistant.name.split(" ")[0]!;
  return (await assistantHasStarted(db, person)) ? <SeeReports assistant={assistant} /> : <FillDesk assistant={assistant} />;
}

/** The work that waits for this role. */
async function Home({ person }: { person: Person }) {
  const db = database();
  const queue = await listFiles(db, person);
  switch (person.role) {
    case "assistant":
      return <AssistantHome queue={queue} otherEmails={(await listOtherEmails(db, person)).length} />;
    case "underwriter":
      return <Decisions queue={queue} {...(inDemo() && queue.files.length === 0 ? { empty: await emptyDesk(db, person) } : {})} />;
    case "senior_underwriter":
      return <DecisionQueue role={person.role} queue={queue} hint={demoHint(person.role)} />;
    case "compliance_lead":
      return <HoldsQueue queue={queue} hint={demoHint(person.role)} />;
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
      <WorkspaceShell person={person}>
        <Suspense fallback={<ListLoading />}>
          <Home person={person} />
        </Suspense>
      </WorkspaceShell>
    );
  }
  return (
    <AppShell>
      <div className="grid max-w-5xl gap-6">
        <div>
          <h1 className="text-2xl font-semibold">{product.fullName}</h1>
          <p className="text-ink-muted">{product.line}</p>
        </div>
        {inDemo() ? (
          <>
            <p className="max-w-prose">Start as Maya Brooks, the assistant. Switch to Daniel Reyes to decide. All eight submissions are invented, and the copy is yours.</p>
            <DemoSignIn people={DEMO_CAST} />
          </>
        ) : (
          <p>Demo sign-in is switched off on this site.</p>
        )}
      </div>
    </AppShell>
  );
}
