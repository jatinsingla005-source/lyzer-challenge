import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ListPage } from "@/components/queue";
import { EmptyState } from "@/components/ui/states";
import { WorkspaceShell } from "@/components/workspace-shell";
import { WORKS_IN_REPORTS } from "@/domain/navigation";
import { viewer } from "@/server/auth/page";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const person = await viewer();
  if (!person || !WORKS_IN_REPORTS.includes(person.role)) redirect("/");
  return (
    <WorkspaceShell person={person}>
      <ListPage title="Settings">
        <EmptyState title="Nothing to set yet">This page is a placeholder. The rules, and signing out, are in the menu under your name.</EmptyState>
      </ListPage>
    </WorkspaceShell>
  );
}
