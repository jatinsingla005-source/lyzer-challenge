import { changing, click } from "@/server/api/route";
import { simulateReply } from "@/server/files/sample-reply";

export const POST = changing(click, ({ db, person, params, body }) => simulateReply(db, person, params.id!, body.requestId));
