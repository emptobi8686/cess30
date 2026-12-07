import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { healthResponse } from "@/lib/health/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Uptime check for an external monitor (W7): 200 when the database answers, 503 otherwise.
 * The ping is a HEAD-style select on a reference table, so no rows are read or returned.
 */
export async function GET() {
  let databaseOk = false;
  try {
    const admin = createAdminSupabaseClient();
    const { error } = await admin.from("academic_levels").select("code", { head: true }).limit(1);
    databaseOk = !error;
    if (error) console.error("Health check: database ping failed.", { code: error.code });
  } catch (error) {
    console.error("Health check failed.", { errorName: error instanceof Error ? error.name : "unknown" });
  }
  const { status, body } = healthResponse(databaseOk);
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
