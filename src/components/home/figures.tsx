import clsx from "clsx";
import Link from "next/link";
import { usualReply } from "@/domain/pace";
import type { FileRow } from "@/domain/views";

export interface HomeFigure {
  label: string;
  value: string;
  /** The value is words and not a number yet, so it shouldn't shout. */
  quiet?: boolean;
  note?: string | undefined;
  /** The reports it counts. */
  href?: string;
}

/** How fast we answer brokers. The aim is a day. */
export function replySpeed(files: readonly FileRow[]): HomeFigure {
  const usual = usualReply(files.map(({ receivedAt, details }) => ({ receivedAt, repliedAt: details?.repliedAt ?? null })));
  return {
    label: "Usual time to reply",
    value: usual?.text ?? "No replies yet",
    quiet: !usual,
    note: usual ? `${usual.withinADay} of ${usual.replies} within a day` : "We aim for a day",
  };
}

/** The few numbers a day starts with. */
export const Figures = ({ figures }: { figures: readonly HomeFigure[] }) => (
  <ul className={clsx("grid gap-px overflow-hidden rounded-card border border-line bg-line", figures.length === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3")}>
    {figures.map(({ label, value, quiet, note, href }) => {
      const content = (
        <>
          <span className="text-sm text-ink-muted">{label}</span>
          <span className={quiet ? "text-xl text-ink-muted" : "text-2xl font-semibold"}>{value}</span>
          {note && <span className="text-sm text-ink-muted">{note}</span>}
        </>
      );
      return (
        <li key={label} className="grid bg-surface">
          {href ? (
            <Link href={href} className="grid content-start gap-1 p-5 -outline-offset-2 hover:bg-canvas">
              {content}
            </Link>
          ) : (
            <div className="grid content-start gap-1 p-5">{content}</div>
          )}
        </li>
      );
    })}
  </ul>
);
