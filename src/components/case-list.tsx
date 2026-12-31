import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { fullDollars } from "@/domain/labels";
import { ago } from "@/domain/pace";
import type { FileRow } from "@/domain/views";
import { Badge, type Tone } from "./ui/badge";

export const nameOf = ({ insuredName, reference }: Pick<FileRow, "insuredName" | "reference">) => insuredName ?? reference;

/** The same three colours wherever these three words appear. */
export const RECOMMENDED = {
  quote: { label: "Quote", tone: "good" },
  refer: { label: "Refer", tone: "warn" },
  decline: { label: "Decline", tone: "bad" },
} as const satisfies Record<string, { label: string; tone: Tone }>;

export const valueOf = ({ details }: FileRow) => (details?.totalValue == null ? "Value not known" : fullDollars(details.totalValue));
const received = ({ daysOpen }: FileRow) => `Received ${ago(daysOpen).toLowerCase()}`;

/** A row that is one large link. */
export function ListRow({ href, title, badge, text, aside }: { href: string; title: string; badge?: ReactNode; text?: ReactNode; aside?: ReactNode }) {
  return (
    <li className="relative flex items-center gap-4 px-5 py-4 hover:bg-canvas">
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={href} className="font-medium text-brand wrap-anywhere after:absolute after:inset-0">
            {title}
          </Link>
          {badge}
        </span>
        {text && <span className="text-sm">{text}</span>}
      </span>
      {aside}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-control-line" />
    </li>
  );
}

/** A report this person hasn't opened, or one the broker has written about since. */
export const Fresh = ({ file: { details, isNew } }: { file: FileRow }) =>
  details?.newMessage ? <Badge tone="new">New message</Badge> : isNew ? <Badge tone="new">New</Badge> : null;

/** One case, with what it needs and when it came in. */
export function CaseRow({ file, text, recommend = false, markNew = false }: { file: FileRow; text: ReactNode; recommend?: boolean; markNew?: boolean }) {
  const advice = file.details?.recommends;
  return (
    <ListRow
      href={`/submissions/${file.id}`}
      title={nameOf(file)}
      badge={markNew && <Fresh file={file} />}
      text={text}
      aside={
        <span className="grid shrink-0 gap-1 text-sm text-ink-muted sm:flex sm:items-center">
          {recommend && <span className="sm:w-28">{advice && <Badge tone={RECOMMENDED[advice].tone}>{RECOMMENDED[advice].label}</Badge>}</span>}
          <span className="sm:w-40">{received(file)}</span>
        </span>
      }
    />
  );
}

export function ListSection({ title, id, action, children }: { title: string; id: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid content-start gap-3 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Rows = ({ children }: { children: ReactNode }) => (
  <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{children}</ul>
);
