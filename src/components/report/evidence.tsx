"use client";

import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Evidence, EvidenceDocument } from "@/domain/evidence";
import { DocumentText, OPENS_DOCUMENT, SourceLink } from "../file/source";
import { SidePanel } from "../ui/dialog";

/** What a row opens. A calculation also says how it was made, and from what. */
export interface Proof extends Evidence {
  how?: string | null;
  inputs?: { label: string; text: string; documents: EvidenceDocument[] }[];
}

function ChosenDocument({ fileId, documents }: { fileId: string; documents: readonly EvidenceDocument[] }) {
  const [chosen, setChosen] = useState(0);
  const { source, cited } = documents[chosen]!;
  return (
    <div className="grid gap-4">
      {documents.length > 1 ? (
        <div role="group" aria-label="Documents" className="flex flex-wrap gap-2">
          {documents.map(({ source: each, label }, index) => (
            <button
              key={each}
              type="button"
              aria-pressed={index === chosen}
              onClick={() => setChosen(index)}
              className={clsx("min-h-8 rounded border px-3 py-1 text-left text-sm wrap-anywhere", index === chosen ? "border-brand bg-brand-soft text-brand" : "border-control-line hover:bg-canvas")}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <h3 className="font-medium wrap-anywhere">{documents[0]!.label}</h3>
      )}
      <DocumentText key={source} fileId={fileId} source={source} cited={cited} />
    </div>
  );
}

const ProofBody = ({ fileId, proof: { how, inputs = [], documents, others } }: { fileId: string; proof: Proof }) => (
  <div className="grid gap-4">
    {how && <p>{how}</p>}
    {inputs.length > 0 && (
      <dl className="divide-y divide-line border-y border-line text-sm">
        {inputs.map(({ label, text, documents: from }) => (
          <div key={label} className="flex flex-wrap items-baseline gap-x-4 py-2">
            <dt className="min-w-0 flex-1 basis-40 text-ink-muted">{label}</dt>
            <dd className="font-medium">{text}</dd>
            {from.map(({ source, label: name, cited }) => (
              <dd key={source}>
                <SourceLink fileId={fileId} source={source} cited={cited} label={name} />
              </dd>
            ))}
          </div>
        ))}
      </dl>
    )}
    {others.map(({ title, text }) => (
      <div key={title}>
        <h3 className="font-medium wrap-anywhere">{title}</h3>
        <p className="wrap-anywhere">{text}</p>
      </div>
    ))}
    {inputs.length === 0 && documents.length > 0 && <ChosenDocument fileId={fileId} documents={documents} />}
  </div>
);

/** Text that opens where it came from. The whole row it sits in can be clicked, so give that row `relative`. */
export function Proven({ fileId, title, name, proof, className, arrow = true, children }: { fileId: string; title: string; name?: string; proof: Proof; className?: string; arrow?: boolean; children: ReactNode }) {
  const shown = proof.documents.length + proof.others.length + (proof.inputs?.length ?? 0) > 0;
  if (!shown) return <span className={className}>{children}</span>;
  return (
    <SidePanel
      title={title}
      {...(proof.documents.length && !proof.inputs?.length ? { description: OPENS_DOCUMENT } : {})}
      trigger={
        <button
          type="button"
          data-source
          aria-label={name}
          className={clsx(
            "group flex w-full items-start gap-2 text-left outline-none after:absolute after:inset-0 after:rounded focus-visible:after:outline-2 focus-visible:after:outline-brand",
            className,
          )}
        >
          <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
          {arrow && <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-control-line opacity-50 group-hover:text-brand group-hover:opacity-100" />}
        </button>
      }
    >
      <ProofBody fileId={fileId} proof={proof} />
    </SidePanel>
  );
}
