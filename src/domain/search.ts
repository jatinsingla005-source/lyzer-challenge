import type { FileRow } from "./views";

const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word has to be in the business, the broker or the reference. It searches only what it's given. */
export function searchFiles(files: readonly FileRow[], query: string): FileRow[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return files.filter(({ insuredName, reference, details }) => {
    const text = plain([insuredName, details?.brokerFirm, reference].filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  });
}
