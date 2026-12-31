import { headers } from "next/headers";
import type { Person } from "@/domain/people";
import { signedIn } from "./index";

/** Who is looking at this page. A page can't set cookies, so only API requests keep a session alive. */
export async function viewer(): Promise<Person | null> {
  return (await signedIn(await headers(), { refresh: false }))?.person ?? null;
}
