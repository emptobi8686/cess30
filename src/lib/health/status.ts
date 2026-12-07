/** Uptime check body (W7). Pure; unit-tested. Carries no data, versions or secrets. */
export type HealthBody = { status: "ok" | "degraded"; database: "ok" | "unreachable"; checkedAt: string };

export function healthResponse(databaseOk: boolean, now: Date = new Date()): { status: 200 | 503; body: HealthBody } {
  return {
    status: databaseOk ? 200 : 503,
    body: {
      status: databaseOk ? "ok" : "degraded",
      database: databaseOk ? "ok" : "unreachable",
      checkedAt: now.toISOString(),
    },
  };
}
