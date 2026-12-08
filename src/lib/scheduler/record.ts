import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export type SchedulerJob = "notifications" | "tutorial_links" | "ai_jobs";

/**
 * Records one scheduler run for the admin overview. Never throws: a failure to record must
 * not fail the job itself. `error` is a short name, never a message that could hold data.
 */
export async function recordSchedulerRun(
  job: SchedulerJob,
  startedAt: Date,
  result: { ok: true; details: Record<string, number> } | { ok: false; error: string }
): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    const { error } = await admin.rpc("record_scheduler_run", {
      p_job: job,
      p_started_at: startedAt.toISOString(),
      p_ok: result.ok,
      p_details: result.ok ? result.details : {},
      p_error: result.ok ? null : result.error.slice(0, 200),
    });
    if (error) console.error("Could not record the scheduler run.", { job, code: error.code });
  } catch (error) {
    console.error("Could not record the scheduler run.", { job, errorName: error instanceof Error ? error.name : "unknown" });
  }
}
