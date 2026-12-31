import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ListPage } from "@/components/queue";
import { ChangeRules } from "@/components/rule-actions";
import { can } from "@/domain/permissions";
import { viewer } from "@/server/auth/page";
import { database } from "@/server/database/client";
import { listRules } from "@/server/rules/versions";

export const metadata: Metadata = { title: "Suggest a rule change" };

export default async function ChangeRulesPage() {
  const person = await viewer();
  if (!person) redirect("/");
  if (can(person, "draft_rules").allowed !== true) redirect("/rules");
  const { guides } = await listRules(database(), person);
  return (
    <WorkspaceShell person={person}>
      <Link href="/rules" className="mb-2 inline-flex min-h-6 items-center text-sm text-brand underline underline-offset-4">
        Back to rules
      </Link>
      <ListPage title="Suggest a rule change">
        <p className="max-w-prose">
          Change only what you need. You&apos;ll then see which files it would affect, and the Chief Underwriting Officer has to approve it before it&apos;s used.
        </p>
        <ChangeRules guide={guides.find(({ status }) => status === "published")!.content} />
      </ListPage>
    </WorkspaceShell>
  );
}
