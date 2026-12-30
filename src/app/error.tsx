"use client";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <AppShell>
      <ErrorState heading="h1" title="This page didn't load" action={<Button onClick={reset}>Try again</Button>}>
        <p>Something went wrong on our side. Nothing you saved has been lost.</p>
      </ErrorState>
    </AppShell>
  );
}
