import { checkHealth } from "@/server/health/check";
import { webPool } from "@/server/web";

export const dynamic = "force-dynamic";

/** Fails only when the database is down. A stopped worker is reported, but restarting the web app wouldn't fix it. */
export async function GET(): Promise<Response> {
  const health = await checkHealth(webPool());
  return Response.json(health, {
    status: health.database.status === "up" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
