import type { ReactNode } from "react";
import { classNames } from "./class-names";

/** Holds blocks laid out like the finished content, so nothing jumps when it arrives. */
export function Skeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="flex flex-col gap-2">
        {children}
      </div>
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <span aria-hidden="true" className={classNames("block max-w-full rounded-control bg-line", className)} />;
}
