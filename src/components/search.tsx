"use client";

import { Search as Magnifier } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { searchFiles } from "@/domain/search";
import type { Queue } from "@/domain/views";
import { get } from "./api";
import { StatusBadge } from "./status-badge";

const SHOWN = 8;

/** Finds any file this person may see. What they type stays in the browser, because it can be a business's name. */
export function Search() {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<Queue["files"] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = async () => {
    const answer = await get<Queue>("submissions");
    if (answer.ok) setFiles(answer.data.files);
    setProblem(answer.ok ? null : answer.message);
  };
  const close = () => setOpen(false);
  const found = files ? searchFiles(files, text) : [];
  const typed = text.trim() !== "";
  const message = problem ?? (!files ? "Loading" : found.length === 0 ? "No files match. Try part of a name or a reference." : found.length === 1 ? "1 file" : `${found.length} files`);

  return (
    <div
      ref={box}
      role="search"
      className="relative flex min-w-0 grow basis-64 items-center gap-2 sm:max-w-md"
      onBlur={({ relatedTarget }) => {
        if (!box.current?.contains(relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        close();
        box.current?.querySelector("input")?.focus();
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search
      </label>
      <Magnifier aria-hidden className="pointer-events-none absolute left-3 size-4 text-ink-muted" />
      <input
        id={id}
        type="search"
        autoComplete="off"
        placeholder="Search by business, broker or reference"
        className="h-10 w-full min-w-0 rounded border border-control-line bg-surface pr-3 pl-9 text-sm placeholder:text-ink-muted"
        value={text}
        onFocus={() => {
          setOpen(true);
          void load();
        }}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "ArrowDown") return;
          event.preventDefault();
          box.current?.querySelector("a")?.focus();
        }}
      />
      {open && typed && (
        <div className="absolute top-full right-0 left-0 z-40 mt-1 rounded border border-line bg-surface shadow-overlay">
          <p role="status" className="px-3 py-2 text-sm text-ink-muted">
            {message}
          </p>
          {found.length > 0 && (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
              {found.slice(0, SHOWN).map((file) => (
                <li key={file.id}>
                  <Link href={`/submissions/${file.id}`} onClick={close} className="grid gap-1 px-3 py-2 text-sm hover:bg-canvas">
                    <span className="font-medium wrap-anywhere">{file.insuredName ?? file.reference}</span>
                    <span className="flex flex-wrap items-center gap-2 text-ink-muted">
                      {[file.insuredName && file.reference, file.details?.brokerFirm].filter(Boolean).join(" · ")}
                      <StatusBadge status={file.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {found.length > SHOWN && <p className="border-t border-line px-3 py-2 text-sm">Showing the first {SHOWN}. Type more to narrow it down.</p>}
        </div>
      )}
    </div>
  );
}
