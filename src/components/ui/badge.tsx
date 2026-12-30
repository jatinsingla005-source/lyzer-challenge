import clsx from "clsx";
import { ArrowUpRight, CircleAlert, CircleCheck, CircleX, Minus, type LucideIcon } from "lucide-react";

export type Tone = "good" | "warn" | "bad" | "info" | "neutral";

const tones: Record<Tone, { icon: LucideIcon; className: string }> = {
  good: { icon: CircleCheck, className: "bg-good-soft text-good" },
  warn: { icon: CircleAlert, className: "bg-warn-soft text-warn" },
  bad: { icon: CircleX, className: "bg-bad-soft text-bad" },
  info: { icon: ArrowUpRight, className: "bg-info-soft text-info" },
  neutral: { icon: Minus, className: "border border-line bg-surface text-ink-muted" },
};

/** Always a word and an icon, so the meaning never depends on colour. */
export function Badge({ tone, children }: { tone: Tone; children: string }) {
  const { icon: Icon, className } = tones[tone];
  return (
    <span
      className={clsx("inline-flex items-center gap-1 justify-self-start rounded px-2 py-0.5 text-sm font-medium", className)}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {children}
    </span>
  );
}
