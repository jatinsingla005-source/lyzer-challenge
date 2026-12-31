import { reading } from "@/server/api/route";
import { listPeople } from "@/server/people/manage";

export const GET = reading(({ db, person }) => listPeople(db, person));
