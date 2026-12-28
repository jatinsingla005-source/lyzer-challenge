"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "./button";

interface ErrorStateProps {
  /** What happened, in plain words. */
  title: string;
  /** What is safe, such as "Your draft is saved". */
  safe: string;
  onRetry: () => void;
  retrying?: boolean;
}

export function ErrorState({ title, safe, onRetry, retrying = false }: ErrorStateProps) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-control bg-bad-soft p-6">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-bad" />
      <div className="flex min-w-0 flex-col items-start gap-2">
        <p className="text-base font-semibold text-bad">{title}</p>
        <p className="text-base">{safe}</p>
        <Button variant="secondary" onClick={onRetry} working={retrying ? "Trying again" : undefined}>
          Try again
        </Button>
      </div>
    </div>
  );
}
