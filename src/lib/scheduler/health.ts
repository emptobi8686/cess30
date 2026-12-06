/**
 * Scheduler health (W6). Pure, so it is unit-tested; the admin overview supplies the rows.
 * The notification job runs every minute, so a run older than LATE_AFTER_MINUTES means the
 * scheduler has stopped calling us.
 */
export type SchedulerRun = { finished_at: string; ok: boolean; error: string | null };

export type SchedulerHealth =
  | { state: "never" }
  | { state: "ok"; minutesAgo: number }
  | { state: "late"; minutesAgo: number }
  | { state: "failing"; minutesAgo: number; error: string | null; lastSuccessMinutesAgo: number | null };

export const LATE_AFTER_MINUTES = 10;

function minutesBetween(from: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 60_000));
}

export function schedulerHealth(
  lastRun: SchedulerRun | null,
  lastSuccess: Pick<SchedulerRun, "finished_at"> | null,
  now: Date = new Date()
): SchedulerHealth {
  if (!lastRun) return { state: "never" };
  const minutesAgo = minutesBetween(lastRun.finished_at, now);
  if (!lastRun.ok) {
    return {
      state: "failing",
      minutesAgo,
      error: lastRun.error,
      lastSuccessMinutesAgo: lastSuccess ? minutesBetween(lastSuccess.finished_at, now) : null,
    };
  }
  return minutesAgo > LATE_AFTER_MINUTES ? { state: "late", minutesAgo } : { state: "ok", minutesAgo };
}

function ago(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

export function describeSchedulerHealth(health: SchedulerHealth): string {
  switch (health.state) {
    case "never":
      return "No runs recorded yet.";
    case "ok":
      return `Last run ${ago(health.minutesAgo)}.`;
    case "late":
      return `Last run ${ago(health.minutesAgo)}. The scheduler may have stopped.`;
    case "failing":
      return `Failing: last run ${ago(health.minutesAgo)} did not complete${health.error ? ` (${health.error})` : ""}. ` +
        (health.lastSuccessMinutesAgo === null ? "No successful run on record." : `Last success ${ago(health.lastSuccessMinutesAgo)}.`);
  }
}
