import { reading } from "@/server/api/route";
import { readSource } from "@/server/files/read";

export const GET = reading(({ db, person, params }) => readSource(db, person, params.id!, params.source!));
