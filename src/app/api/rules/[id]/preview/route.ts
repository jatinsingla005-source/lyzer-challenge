import { reading } from "@/server/api/route";
import { previewRules } from "@/server/rules/versions";

export const GET = reading(({ db, person, params }) => previewRules(db, person, params.id!));
