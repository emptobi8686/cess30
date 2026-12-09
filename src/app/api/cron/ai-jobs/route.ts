import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { describeAiError } from "@/lib/ai/ai-config";
import { aiClientFromEnv } from "@/lib/ai/gemini";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { recordSchedulerRun } from "@/lib/scheduler/record";
import { supabaseAiJobStore } from "@/features/ai-study/store";
import { runOneAiJob } from "@/features/ai-study/worker";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_JOBS_PER_CALL = 2;
const STOP_STARTING_AFTER_MS = 240_000;
const DEFAULT_DAILY_LIMIT = 40;

function dailyLimit(): number {
  const value = Number.parseInt(process.env.AI_DAILY_JOB_LIMIT ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_DAILY_LIMIT;
}

/**
 * Study aids (AI): every two minutes the scheduler calls this to run up to two queued jobs.
 * Without GEMINI_API_KEY and GEMINI_MODEL it does nothing and says so in the scheduler log.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const startedAt = new Date();
  const ai = aiClientFromEnv();
  if (!ai) {
    await recordSchedulerRun("ai_jobs", startedAt, { ok: true, details: { not_configured: 1 } });
    return NextResponse.json({ skipped: "not_configured" });
  }
  const counts = { succeeded: 0, failed: 0, retry: 0, limit: 0 };
  try {
    const store = supabaseAiJobStore(createAdminSupabaseClient());
    for (let i = 0; i < MAX_JOBS_PER_CALL && Date.now() - startedAt.getTime() < STOP_STARTING_AFTER_MS; i += 1) {
      const result = await runOneAiJob({
        store,
        ai,
        dailyLimit: dailyLimit(),
        onAttemptError: ({ jobId, kind, attempt, error }) =>
          console.error("AI job attempt failed.", { jobId, kind, attempt, ...describeAiError(error) }),
      });
      if (result.outcome === "idle") break;
      counts[result.outcome] += 1;
      if (result.outcome === "limit") break;
    }
    await recordSchedulerRun("ai_jobs", startedAt, { ok: true, details: counts });
    return NextResponse.json(counts);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "unknown";
    console.error("AI job run failed.", { errorName });
    await recordSchedulerRun("ai_jobs", startedAt, { ok: false, error: errorName });
    return NextResponse.json({ error: "The AI jobs could not run." }, { status: 500 });
  }
}
