import { z } from "zod";
import { changing } from "@/server/api/route";
import { recordViewing } from "@/server/files/viewing";

export const POST = changing(z.strictObject({}), ({ db, person, params }) => recordViewing(db, person, params.id!));
