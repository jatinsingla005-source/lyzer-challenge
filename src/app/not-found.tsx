import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/ui/states";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <AppShell>
      <EmptyState heading="h1" title="Page not found">
        <p>The address may be wrong, or the page may have moved.</p>
        <Link href="/" className="text-brand underline underline-offset-4">
          Go to the home page
        </Link>
      </EmptyState>
    </AppShell>
  );
}
