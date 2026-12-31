import { reading } from "@/server/api/route";
import { teamResults } from "@/server/results";

export const GET = reading(({ db, person }) => teamResults(db, person));
