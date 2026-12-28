import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  /** What this list is for and what will appear in it. */
  children: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-2 p-6">
      <p className="text-base font-semibold">{title}</p>
      <div className="max-w-prose text-base text-ink-muted">{children}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
