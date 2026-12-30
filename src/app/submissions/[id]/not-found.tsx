import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/ui/states";

export default function NoFile() {
  return (
    <AppShell>
      <EmptyState heading="h1" title="You can't open this file">
        <p>It doesn&apos;t exist, or you don&apos;t have access to it.</p>
        <Link href="/" className="text-brand underline underline-offset-4">
          Go to your work
        </Link>
      </EmptyState>
    </AppShell>
  );
}
