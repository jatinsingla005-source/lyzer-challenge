import Link from "next/link";

export interface HomeFigure {
  label: string;
  value: string;
  note?: string | undefined;
  /** The reports it counts. */
  href?: string;
}

/** The three numbers a day starts with. */
export const Figures = ({ figures }: { figures: readonly HomeFigure[] }) => (
  <ul className="grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3">
    {figures.map(({ label, value, note, href }) => {
      const content = (
        <>
          <span className="text-sm text-ink-muted">{label}</span>
          <span className="text-2xl font-semibold">{value}</span>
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
