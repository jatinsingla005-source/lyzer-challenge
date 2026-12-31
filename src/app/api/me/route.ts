import { reading } from "@/server/api/route";

export const GET = reading(async ({ person: { id, name, role, authorityLimit } }) => ({ id, name, role, authorityLimit }));
