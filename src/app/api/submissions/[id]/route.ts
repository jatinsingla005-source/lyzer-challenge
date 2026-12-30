import { reading } from "@/server/api/route";
import { readFile } from "@/server/files/read";

export const GET = reading(({ db, person, params }) => readFile(db, person, params.id!));
