/** One number that sums something up. `quiet` is for words in place of a number. */
export function Figure({ label, value, note, quiet = false }: { label: string; value: string; note?: string; quiet?: boolean }) {
  return (
    <div className="grid content-start gap-1 border-t border-line pt-3">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className={quiet ? "min-h-9 pt-1" : "text-2xl font-semibold tabular-nums"}>{value}</dd>
      {note && <dd className="text-sm text-ink-muted">{note}</dd>}
    </div>
  );
}
