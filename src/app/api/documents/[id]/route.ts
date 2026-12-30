import { reading } from "@/server/api/route";
import { readDocument } from "@/server/files/read";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain; charset=utf-8",
};

/** Always a download. A broker's file is never run as a page on this site. */
export const GET = reading(async ({ db, person, params }) => {
  const document = await readDocument(db, person, params.id!);
  return new Response(new Uint8Array(document.content), {
    headers: {
      "Content-Type": TYPES[document.type] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
});
