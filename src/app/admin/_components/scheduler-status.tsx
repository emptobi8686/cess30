import { Activity } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { describeSchedulerHealth, schedulerHealth, type SchedulerRun } from "@/lib/scheduler/health";

const LABEL = { ok: "Running", late: "Late", failing: "Failing", never: "No runs yet" } as const;
const TONE = { ok: "secondary", late: "outline", failing: "destructive", never: "outline" } as const;

/** Notification scheduler health for administrators (scheduler_runs is admin-readable only). */
export async function SchedulerStatus() {
  const supabase = await createServerSupabaseClient();
  const [last, success] = await Promise.all([
    supabase
      .from("scheduler_runs")
      .select("finished_at, ok, error")
      .eq("job", "notifications")
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("scheduler_runs")
      .select("finished_at")
      .eq("job", "notifications")
      .eq("ok", true)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const unavailable = Boolean(last.error);
  const health = schedulerHealth((last.data as SchedulerRun | null) ?? null, success.data ?? null);

  return (
    <Card className="border-border/80 bg-card" data-testid="scheduler-status">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="size-4 text-muted-foreground" aria-hidden />
          Notification scheduler
        </CardTitle>
        {unavailable ? null : <Badge variant={TONE[health.state]}>{LABEL[health.state]}</Badge>}
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          {unavailable ? "Scheduler status is unavailable right now." : describeSchedulerHealth(health)}
        </p>
      </CardContent>
    </Card>
  );
}
