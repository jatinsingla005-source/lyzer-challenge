import type { CheckedPoint, FullView } from "@/domain/views";
import { Badge } from "../ui/badge";
import { SidePanel } from "../ui/dialog";

function Points({ title, points }: { title: string; points: readonly CheckedPoint[] }) {
  if (!points.length) return null;
  return (
    <section className="grid gap-1">
      <h3 className="font-medium">{title}</h3>
      <ul className="divide-y divide-line">
        {points.map(({ text, answer }) => (
          <li key={text} className="grid gap-1 py-3">
            <span className="wrap-anywhere">{text}</span>
            {answer && <span className="text-sm text-ink-muted wrap-anywhere">The first agent answered: {answer}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the second agent made of the first one's work. It says nothing when they agree. */
export function SecondCheck({ file }: { file: FullView }) {
  const checker = file.recommendation?.checker;
  if (!checker) return null;
  if (checker.status === "not_checked") return <Badge tone="warn">Not double-checked</Badge>;
  const open = checker.points.filter(({ agrees }) => !agrees);
  if (!open.length) return null;
  const title = `Second check disagreed on ${open.length} ${open.length === 1 ? "point" : "points"}`;
  return (
    <SidePanel
      title={title}
      description="A second agent compares every statement with its source."
      trigger={
        <button type="button" className="inline-flex items-center gap-1 rounded hover:underline">
          <Badge tone="warn">{title}</Badge>
        </button>
      }
    >
      <div className="grid gap-6">
        <Points title="Still open" points={open} />
        <Points title="Dealt with" points={checker.points.filter(({ agrees }) => agrees)} />
      </div>
    </SidePanel>
  );
}
