import { z } from "zod";
import { changing, reading, requestId } from "@/server/api/route";
import { listFiles } from "@/server/files/read";
import { LARGEST_UPLOAD, UPLOAD_INPUT, uploadEmail } from "@/server/files/upload";

export const GET = reading(({ db, person }) => listFiles(db, person));

/** An email and its files, pasted in by the assistant. */
export const POST = changing(
  z.strictObject({ requestId, input: UPLOAD_INPUT }),
  ({ db, person, body }) => uploadEmail(db, person, body.input, body.requestId),
  { largest: LARGEST_UPLOAD },
);
