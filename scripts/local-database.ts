import { requireVariable } from "@/config/environment";

/** Seeding and resetting change or destroy data, so they only ever run on this computer's development databases. */
export function localDatabaseUrl(): string {
  const url = new URL(requireVariable("DATABASE_URL"));
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && !url.searchParams.has("host");
  if (!local || !/^\/jlyzer(_\w+)?_(dev|test)$/.test(url.pathname)) {
    throw new Error("This only runs on a local jlyzer database whose name ends in _dev or _test.");
  }
  return url.toString();
}
