import { database } from "@/server/database/client";
import { checkHealth } from "@/server/health";

export const dynamic = "force-dynamic";

/**
 * Fails only when the database is down. A stopped worker is reported but still
 * returns 200, so Railway doesn't roll back a healthy web app because of it. The same goes for a late backup.
 */
export async function GET(): Promise<Response> {
  const health = await checkHealth(database());
  const status = health.database === "down" ? "down" : health.worker === "ok" && health.backup !== "late" ? "ok" : "degraded";
  return Response.json(
    { status, ...health },
    { status: health.database === "down" ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
