import { CircleAlert, CircleCheck, CircleDashed, CircleX, Info } from "lucide-react";
import { classNames } from "./class-names";

const tones = {
  good: { icon: CircleCheck, classes: "bg-good-soft text-good" },
  warn: { icon: CircleAlert, classes: "bg-warn-soft text-warn" },
  bad: { icon: CircleX, classes: "bg-bad-soft text-bad" },
  info: { icon: Info, classes: "bg-info-soft text-info" },
  neutral: { icon: CircleDashed, classes: "bg-canvas text-ink-muted" },
};

export type BadgeTone = keyof typeof tones;

/** Always an icon and words, so the meaning never depends on colour. */
export function Badge({ tone, children }: { tone: BadgeTone; children: string }) {
  const { icon: Icon, classes } = tones[tone];
  return (
    <span className={classNames("inline-flex items-center gap-1 rounded-control px-2 py-0.5 text-sm font-medium", classes)}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </span>
  );
}
