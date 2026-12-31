import clsx from "clsx";
import { CircleX } from "lucide-react";
import type { ReactNode } from "react";

type StateProps = {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  /** Use h1 when this is the whole page. */
  heading?: "h1" | "h2" | "h3";
};

/** What the list is for, and what will appear in it. */
export function EmptyState({ title, children, action, heading: Heading = "h2" }: StateProps) {
  return (
    <div className="grid justify-items-start gap-2 rounded border border-line bg-surface p-6">
      <Heading className="text-xl font-semibold">{title}</Heading>
      <div className="max-w-prose text-ink-muted">{children}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** What happened, what is safe, and a way to retry. */
export function ErrorState({ title, children, action, heading: Heading = "h2" }: StateProps) {
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded border border-bad bg-surface p-6">
      <Heading className="flex items-center gap-2 text-xl font-semibold text-bad">
        <CircleX aria-hidden className="size-5 shrink-0" />
        {title}
      </Heading>
      <div className="max-w-prose">{children}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Wrap skeletons in this so a screen reader hears one message, not a list of shapes. */
export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("animate-pulse rounded bg-line", className ?? "h-4 w-full")} />;
}

/** Holds the space of a list while the server gets it. */
export const ListLoading = () => (
  <Loading label="Loading">
    <div className="grid gap-4 rounded border border-line bg-surface p-4">
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-6 w-full" />
      ))}
    </div>
  </Loading>
);
