import type { FullView } from "@/domain/views";
import { SourceLink } from "./source";

type File = Pick<FullView, "id" | "documents">;

/** "application.pdf, page 1", or "Email from the broker". */
function nameOf(source: string, { documents }: File, lines: readonly string[]): string {
  if (source.startsWith("E")) return "Email from the broker";
  if (source.startsWith("N")) return "Phone note";
  const name = documents.find(({ number }) => `D${number}` === source)?.name ?? "Document";
  const pages = [...new Set(lines.flatMap((line) => /-P(\d+)-/.exec(line)?.[1] ?? []))];
  return pages.length === 1 ? `${name}, page ${pages[0]}` : name;
}

/** One link for each document a fact came from. */
export function Sources({ file, sources }: { file: File; sources: readonly string[] }) {
  const byDocument = Map.groupBy(
    sources.filter((source) => /^[DEN]\d+-/.test(source)),
    (source) => source.split("-")[0]!,
  );
  return (
    <>
      {[...byDocument].map(([source, lines]) => (
        <SourceLink key={source} fileId={file.id} source={source} cited={lines} label={nameOf(source, file, lines)} />
      ))}
      {sources.some((source) => source.startsWith("person:")) && <span className="text-sm text-ink-muted">Entered by us</span>}
    </>
  );
}
