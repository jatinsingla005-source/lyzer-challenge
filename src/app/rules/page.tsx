import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ListPage } from "@/components/queue";
import { Rules } from "@/components/rules";
import { ListLoading } from "@/components/ui/states";
import type { Person } from "@/domain/people";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listRules, previewRules } from "@/server/rules/versions";

export const metadata: Metadata = { title: "Rules" };

async function Current({ person }: { person: Person }) {
  const db = database();
  const rules = await listRules(db, person);
  // Roles that can't see drafts never get one from the server.
  const waiting = rules.guides.find(({ status }) => status === "draft" || status === "approved");
  return (
    <Rules
      rules={rules}
      preview={waiting ? await previewRules(db, person, waiting.id) : null}
      can={{
        seeVersions: can(person, "see_every_version").allowed === true,
        draft: can(person, "draft_rules").allowed === true,
        approve: can(person, "approve_rules").allowed === true,
      }}
    />
  );
}

export default async function RulesPage() {
  const person = await viewer();
  if (!person) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <ListPage title="Rules">
        <p className="max-w-prose">The rules are plain code, not AI. They give the same answer every time, and no agent can change them.</p>
        <Suspense fallback={<ListLoading />}>
          <Current person={person} />
        </Suspense>
      </ListPage>
    </WorkspaceShell>
  );
}
