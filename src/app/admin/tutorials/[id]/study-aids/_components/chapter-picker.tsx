"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { approveChapterDraftsAction, chooseChaptersAction, startStudyAidsAction } from "@/features/ai-study/actions";
import type { ChapterView, JobState } from "@/features/ai-study/queries";

const REFRESH_MS = 15_000;

/** Keeps the page fresh while a job is waiting or running; stops when none is. */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}

export function StartButton({ tutorialId, label = "Make study aids" }: { tutorialId: string; label?: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await startStudyAidsAction(tutorialId);
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? "Starting…" : label}
      </Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

export function jobLabel(job: JobState | null, drafts: number): string | null {
  if (!job) return null;
  if (job.status === "queued") return "Waiting";
  if (job.status === "running") return "Working";
  if (job.status === "failed") return `Failed: ${job.error ?? "Something went wrong."}`;
  if (job.status === "succeeded") return drafts > 0 ? "Ready to review" : "Reviewed";
  return null;
}

export function ChapterPicker({ tutorialId, chapters }: { tutorialId: string; chapters: ChapterView[] }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      setMessage(null);
      const result = await action();
      setMessage(result.ok ? { error: false, text: done } : { error: true, text: result.error });
      if (result.ok) setChosen(new Set());
    });

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border rounded-md border border-border" data-testid="ai-chapters">
        {chapters.map((c) => {
          const status = jobLabel(c.job, c.drafts);
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              {!c.job ? (
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  aria-label={`Make study aids for ${c.title}`}
                  checked={chosen.has(c.id)}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                  disabled={pending}
                />
              ) : (
                <span className="h-4 w-4" aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                <span className="font-medium">{c.title}</span>
                <span className="text-muted-foreground"> · pages {c.firstPage}–{c.lastPage}</span>
              </span>
              {status ? <Badge variant={c.job?.status === "failed" ? "destructive" : "outline"}>{status}</Badge> : null}
              {c.job?.status === "failed" ? (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => chooseChaptersAction(tutorialId, [c.id]), "Queued again.")}>
                  Try again
                </Button>
              ) : null}
              {c.drafts > 0 ? (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => approveChapterDraftsAction(tutorialId, c.id), "Approved. Items marked “Check this answer” still need you.")}>
                  Approve chapter
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button type="button" disabled={pending || chosen.size === 0} onClick={() => run(() => chooseChaptersAction(tutorialId, [...chosen]), "Queued. Drafts appear here when ready.")}>
        {pending ? "Working…" : `Make study aids for ${chosen.size || "the chosen"} chapter${chosen.size === 1 ? "" : "s"}`}
      </Button>
      {message ? <p role={message.error ? "alert" : "status"} className={message.error ? "text-sm text-destructive" : "text-sm text-primary"}>{message.text}</p> : null}
    </div>
  );
}
