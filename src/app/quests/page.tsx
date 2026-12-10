import { DashboardShell } from "@/components/shared/dashboard-shell";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { requireUserSession } from "@/lib/supabase/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getActiveQuests,
  getMyQuestSubmissions,
  getUserXpSummary,
} from "@/features/quests/queries";
import { formatTimestamp } from "@/lib/dates";
import { SubmitEvidenceDialog } from "./_components/submit-evidence-dialog";
import { FilePreview } from "@/components/shared/file-preview";
import { fileKindOf } from "@/features/quests/quest-file";
import { CancelSubmissionButton } from "./_components/cancel-submission-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Trophy, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { byDeadline, dueLabel, latestAttemptByQuest, questNextStep } from "@/features/quests/attempts";

export const dynamic = "force-dynamic";

function statusBadge(status: string) {
  const variants: Record<string, string> = {
    pending: "bg-yellow-50 text-yellow-700 border-yellow-200",
    approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
    rejected: "bg-rose-50 text-rose-700 border-rose-200",
  };
  return (
    <Badge variant="outline" className={variants[status] ?? "border-border text-muted-foreground"}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

export default async function QuestsPage() {
  const user = await requireUserSession();
  const supabase = await createServerSupabaseClient();

  const [quests, submissions, xpSummary] = await Promise.all([
    getActiveQuests(),
    getMyQuestSubmissions(),
    getUserXpSummary(user.id),
  ]);

  const latestByQuest = latestAttemptByQuest(submissions ?? []);
  const now = new Date();
  const sortedQuests = [...quests].sort(byDeadline);

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, avatar_url")
    .eq("id", user.id)
    .maybeSingle();

  const totalXp = xpSummary.total_xp;
  const questsCompleted = xpSummary.quests_completed;

  return (
    <DashboardShell
      currentLabel="Quests"
      displayName={profile?.full_name}
      avatarUrl={profile?.avatar_url ?? null}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <PageHeader
              eyebrow="Quests"
              title="Participation and submissions"
              description="Complete verified academic quests and submit evidence to earn XP."
            />
          </div>
          <div className="flex items-center gap-3">
            <Card className="p-3">
              <CardContent className="p-0">
                <div className="flex flex-col items-center gap-1">
                  <Trophy className="h-5 w-5 text-primary" />
                  <p className="text-xs font-semibold text-foreground">{totalXp}</p>
                  <p className="text-[10px] text-muted-foreground">Total XP</p>
                </div>
              </CardContent>
            </Card>
            <Card className="p-3">
              <CardContent className="p-0">
                <div className="flex flex-col items-center gap-1">
                  <span className="h-5 w-5 text-emerald-600">&#10003;</span>
                  <p className="text-xs font-semibold text-foreground">{questsCompleted}</p>
                  <p className="text-[10px] text-muted-foreground">Quests completed</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {quests.length === 0 ? (
          <EmptyState
            title="No active quests"
            description="No open quests for your level or courses right now. Quests appear here once your course rep or the department posts one for you."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sortedQuests.map((quest) => {
              const latest = latestByQuest.get(quest.id);
              const due = dueLabel(quest.due_date, now);
              const isOpen = due?.tone !== "overdue";
              const step = questNextStep(latest, isOpen);

              return (
                <Card key={quest.id} className="border-border/80 bg-card hover:border-primary/40 transition-colors">
                  <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                    <CardTitle className="text-base font-semibold">{quest.title}</CardTitle>
                    {latest ? statusBadge(latest.status) : null}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground line-clamp-3">
                      {quest.description}
                    </p>
                    {(() => {
                      const kind = fileKindOf(quest.attachment_path);
                      return kind ? (
                        <FilePreview href={`/api/quests/files/${quest.id}`} kind={kind} name={quest.attachment_name ?? "Attachment"}
                          label={`File for ${quest.title}`} />
                      ) : null;
                    })()}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1">
                        <Trophy className="h-3 w-3 text-muted-foreground" aria-hidden />
                        <span className="font-semibold text-foreground">
                          +{quest.xp_reward} XP
                        </span>
                      </div>
                      {quest.due_date && due ? (
                        <div className="flex items-center gap-1">
                          <Clock className="h-3 w-3 text-muted-foreground" aria-hidden />
                          <span
                            className={cn(
                              "font-medium",
                              due.tone === "overdue" ? "text-destructive" : due.tone === "soon" ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"
                            )}
                            title={formatTimestamp(quest.due_date, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                          >
                            {due.text}
                            <span className="font-normal text-muted-foreground">
                              {" · "}
                              {formatTimestamp(quest.due_date, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </span>
                        </div>
                      ) : null}
                    </div>

                    {latest?.status === "rejected" && latest.rejection_reason ? (
                      <p className="rounded-md border border-destructive/20 bg-destructive/5 px-2.5 py-2 text-xs text-foreground">
                        <span className="font-semibold">Not approved:</span> {latest.rejection_reason}
                      </p>
                    ) : null}

                    <div className="border-t border-border/60 pt-3">
                      {step === "waiting" && latest ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-muted-foreground">Waiting for review.</span>
                            <CancelSubmissionButton submissionId={latest.id} />
                          </div>
                          {(() => {
                            const kind = fileKindOf(latest.evidence_path);
                            return kind ? (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <FilePreview href={`/api/quests/evidence/${latest.id}`} kind={kind} name="Your proof" label="Your proof" size="sm" />
                                You sent this.
                              </div>
                            ) : null;
                          })()}
                        </div>
                      ) : step === "done" ? (
                        <p className="text-xs font-medium text-primary">Completed. XP added to your total.</p>
                      ) : (
                        <SubmitEvidenceDialog
                          questId={quest.id}
                          questTitle={quest.title}
                          disabled={step === "closed"}
                          resubmit={step === "resubmit"}
                        />
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}