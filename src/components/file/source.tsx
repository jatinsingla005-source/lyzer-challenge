"use client";

import { useEffect, useRef, useState } from "react";
import type { SourceView } from "@/server/files/read";
import { get } from "../api";
import { Button } from "../ui/button";
import { SidePanel } from "../ui/dialog";
import { ErrorState, Loading, Skeleton } from "../ui/states";

type Loaded = { view: SourceView } | { problem: string } | undefined;

/** The document as text, with the cited lines highlighted and scrolled into view. */
function Lines({ view, cited }: { view: SourceView; cited: ReadonlySet<string> }) {
  const first = useRef<HTMLElement>(null);
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a clean-up function.
    void first.current?.scrollIntoView({ block: "center" });
  }, [view]);
  const places = Map.groupBy(view.lines, ({ place }) => place);
  const firstCited = view.lines.find(({ id }) => cited.has(id))?.id;
  return (
    <div className="grid gap-6">
      {[...places].map(([place, lines]) => (
        <section key={place ?? "text"} className="grid gap-1">
          {place && <h3 className="text-sm font-medium text-ink-muted">{place}</h3>}
          {[...Map.groupBy(lines, ({ row }) => row)].map(([row, cells]) => (
            <p key={row} className="flex flex-wrap gap-x-4 text-sm wrap-break-word">
              {cells.map(({ id, text }) =>
                cited.has(id) ? (
                  <mark key={id} ref={id === firstCited ? first : undefined} className="rounded bg-warn-soft px-1 font-medium text-ink outline outline-warn">
                    {text}
                  </mark>
                ) : (
                  <span key={id}>{text}</span>
                ),
              )}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Opens one document, email or note beside the page. `cited` are the lines a fact came from. */
export function SourceLink({ fileId, source, cited = [], label }: { fileId: string; source: string; cited?: readonly string[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>();
  async function load() {
    setLoaded(undefined);
    const answer = await get<SourceView>(`submissions/${fileId}/source/${source}`);
    setLoaded(answer.ok ? { view: answer.data } : { problem: answer.message });
  }
  const view = loaded && "view" in loaded ? loaded.view : undefined;
  return (
    <SidePanel
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
      title={view?.title ?? label}
      description={cited.length ? "The highlighted text is where this came from." : "The text we read from it."}
      trigger={
        <button type="button" className="min-h-6 text-left text-sm text-brand underline underline-offset-4 wrap-anywhere">
          {label}
        </button>
      }
      footer={
        view?.documentId && (
          <a
            href={`/api/documents/${view.documentId}`}
            download
            className="inline-flex min-h-10 items-center rounded border border-control-line bg-surface px-4 py-2 text-sm font-medium hover:bg-canvas"
          >
            Download original
          </a>
        )
      }
    >
      {!loaded && (
        <Loading label="Opening the document">
          <div className="grid gap-3">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} />
            ))}
          </div>
        </Loading>
      )}
      {loaded && "problem" in loaded && (
        <ErrorState title="This didn't open" action={<Button onClick={() => void load()}>Try again</Button>}>
          {loaded.problem}
        </ErrorState>
      )}
      {view && <Lines view={view} cited={new Set(cited)} />}
    </SidePanel>
  );
}
