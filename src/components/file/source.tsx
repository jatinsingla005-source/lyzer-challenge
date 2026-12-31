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

/** One document, email or note as text. It loads when it appears, so give it a new key for another one. */
export function DocumentText({ fileId, source, cited = [] }: { fileId: string; source: string; cited?: readonly string[] }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let wanted = true;
    void get<SourceView>(`submissions/${fileId}/source/${source}`).then((answer) => {
      if (wanted) setLoaded(answer.ok ? { view: answer.data } : { problem: answer.message });
    });
    return () => {
      wanted = false;
    };
  }, [fileId, source, tries]);
  if (!loaded) {
    return (
      <Loading label="Opening the document">
        <div className="grid gap-3">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} />
          ))}
        </div>
      </Loading>
    );
  }
  if ("problem" in loaded) {
    const again = () => {
      setLoaded(undefined);
      setTries(tries + 1);
    };
    return (
      <ErrorState title="This didn't open" action={<Button onClick={again}>Try again</Button>}>
        {loaded.problem}
      </ErrorState>
    );
  }
  const { view } = loaded;
  return (
    <div className="grid gap-4">
      {view.documentId && (
        <a href={`/api/documents/${view.documentId}`} download className="inline-flex min-h-6 items-center justify-self-start text-sm text-brand underline underline-offset-4">
          Download original
        </a>
      )}
      <Lines view={view} cited={new Set(cited)} />
    </div>
  );
}

export const OPENS_DOCUMENT = "The highlighted text is where this came from.";

/** Opens one document, email or note beside the page. `cited` are the lines a fact came from. */
export function SourceLink({ fileId, source, cited = [], label }: { fileId: string; source: string; cited?: readonly string[]; label: string }) {
  return (
    <SidePanel
      title={label}
      description={cited.length ? OPENS_DOCUMENT : "The text we read from it."}
      trigger={
        <button type="button" className="min-h-6 text-left text-sm text-brand underline underline-offset-4 wrap-anywhere">
          {label}
        </button>
      }
    >
      <DocumentText fileId={fileId} source={source} cited={cited} />
    </SidePanel>
  );
}
