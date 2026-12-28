"use client";

import { ErrorState } from "@/components/error-state";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return <ErrorState title="This page didn't load" safe="Anything you saved before this is safe." onRetry={retry} />;
}
