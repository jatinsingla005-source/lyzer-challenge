import { documentsOf } from "@/domain/evidence";
import type { FullView } from "@/domain/views";
import { SourceLink } from "./source";

/** One link for each document a fact came from. */
export function Sources({ file, sources }: { file: Pick<FullView, "id" | "documents">; sources: readonly string[] }) {
  return (
    <>
      {documentsOf(file, sources).map(({ source, label, cited }) => (
        <SourceLink key={source} fileId={file.id} source={source} cited={cited} label={label} />
      ))}
      {sources.some((source) => source.startsWith("person:")) && <span className="text-sm text-ink-muted">Entered by us</span>}
    </>
  );
}
