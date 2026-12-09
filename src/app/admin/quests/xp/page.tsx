import { AdminShell } from "@/components/shared/admin-shell";
import { PageHeader } from "@/components/shared/page-header";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getXpOverview } from "@/features/xp-admin/queries";
import { requireAdminPage } from "@/lib/auth/access-server";
import { formatTimestamp } from "@/lib/dates";
import { RemoveXpForm, ResetEveryoneForm, ResetStudentForm, RestoreXpForm } from "./xp-forms";

export const dynamic = "force-dynamic";

const day = { day: "numeric", month: "short", year: "numeric" } as const;

export default async function AdminXpPage() {
  await requireAdminPage();
  const overview = await getXpOverview();

  return (
    <AdminShell currentLabel="Quests">
      <div className="space-y-6">
        <PageHeader eyebrow="Quests" title="Manage XP"
          description="Remove XP given by mistake, or reset it for one student or everyone. Removed XP stops counting on the leaderboard straight away, and you can undo it." />
        <ButtonLink href="/admin/quests" variant="outline" size="sm">Back to quests</ButtonLink>

        {!overview ? (
          <p className="text-sm text-muted-foreground">XP controls are not switched on yet (database update 061).</p>
        ) : (
          <>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Students with XP</CardTitle></CardHeader>
              <CardContent>
                {overview.students.length === 0 ? <p className="text-sm text-muted-foreground">No student has XP right now.</p> : (
                  <ul className="divide-y divide-border rounded-xl border" data-testid="xp-students">
                    {overview.students.map((s) => {
                      const name = overview.names.get(s.user_id) ?? "Student";
                      return (
                        <li key={s.user_id}>
                          <details className="group">
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/40">
                              <span className="font-medium">{name}</span>
                              <span className="tabular-nums text-muted-foreground">{s.total} XP</span>
                            </summary>
                            <div className="space-y-3 border-t bg-muted/20 px-4 py-3">
                              <ul className="space-y-2 text-sm">
                                {s.entries.map((e) => (
                                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
                                    <span>
                                      <span className="font-medium tabular-nums">{e.xp_amount} XP</span>
                                      <span className="text-muted-foreground">, {e.reason}, {formatTimestamp(e.created_at, day)}</span>
                                    </span>
                                    <RemoveXpForm entryId={e.id} label={`${e.xp_amount} XP for ${e.reason}`} />
                                  </li>
                                ))}
                              </ul>
                              <ResetStudentForm studentId={s.user_id} name={name} />
                            </div>
                          </details>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-base">Recently removed</CardTitle></CardHeader>
              <CardContent>
                {overview.removals.length === 0 ? <p className="text-sm text-muted-foreground">Nothing removed.</p> : (
                  <ul className="space-y-3 text-sm">
                    {overview.removals.slice(0, 20).map((r) => (
                      <li key={r.batch} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3">
                        <span>
                          <span className="font-medium">{r.reason}</span>
                          <span className="block text-xs text-muted-foreground">
                            {r.xp} XP from {r.students === 1 ? "1 student" : `${r.students} students`}, {formatTimestamp(r.at, day)}
                          </span>
                        </span>
                        <RestoreXpForm batch={r.batch} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="border-destructive/30">
              <CardHeader className="pb-3"><CardTitle className="text-base">Reset everyone</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">Sets every student back to 0 XP, for example at the start of a new semester. You can undo it under Recently removed.</p>
                <ResetEveryoneForm />
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AdminShell>
  );
}
