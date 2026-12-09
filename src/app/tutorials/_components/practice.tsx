"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { cn } from "cn";
import { startPracticeAction, submitPracticeAction } from "@/features/ai-practice/actions";
import type { PracticeView } from "@/features/ai-practice/answers";

const LETTERS = "ABCDEF";
const DISCLOSURE = "Made with AI from this material. If an answer looks wrong, tell your tutor.";

function useStart(tutorialId: string) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const begin = () =>
    start(async () => {
      setError(null);
      const result = await startPracticeAction(tutorialId);
      if (result.ok) router.push(`/tutorials/${tutorialId}/practice/${result.data.attemptId}`);
      else setError(result.error);
    });
  return { pending, error, begin };
}

/** On a material's page: how many questions there are, the last score, and a start button. */
export function PracticeCard({ tutorialId, count, last }: { tutorialId: string; count: number; last: { score: number; total: number } | null }) {
  const { pending, error, begin } = useStart(tutorialId);
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid="practice-card">
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ListChecks className="size-5" /></span>
        <div className="min-w-0">
          <h3 className="font-semibold">Practice test</h3>
          <p className="text-sm text-muted-foreground">{count} {count === 1 ? "question" : "questions"} from this material.</p>
        </div>
      </div>
      {last ? <p className="text-sm text-muted-foreground">Last score: {last.score}/{last.total}</p> : null}
      <Button type="button" className="w-full" onClick={begin} disabled={pending}>{pending ? "Starting…" : "Start practice"}</Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
    </div>
  );
}

/** A CBT-style test: one question at a time, a grid to jump between them, then the marked answers. */
export function PracticeTest({ view: initial }: { view: PracticeView }) {
  const [view, setView] = useState(initial);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [current, setCurrent] = useState(0);
  const [pending, submit] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const again = useStart(view.tutorial_id);

  const answered = view.items.filter((item) => answers[item.id] !== undefined).length;
  const send = () => {
    const unanswered = view.items.length - answered;
    if (unanswered > 0 && !window.confirm(`You have ${unanswered} unanswered ${unanswered === 1 ? "question" : "questions"}. Submit anyway?`)) return;
    submit(async () => {
      setError(null);
      const result = await submitPracticeAction(view.id, answers);
      if (result.ok) {
        setView(result.data);
        window.scrollTo({ top: 0 });
      } else setError(result.error);
    });
  };

  if (view.submitted) {
    const percent = view.total ? Math.round(((view.score ?? 0) / view.total) * 100) : 0;
    return (
      <div className="space-y-5">
        <section className="flex flex-col gap-4 rounded-3xl border bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p role="status" className="text-3xl font-semibold tracking-tight" data-testid="practice-score">{view.score} out of {view.total}</p>
            <p className="text-sm text-muted-foreground">{percent}% correct. Read the explanations below, then try again.</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" onClick={again.begin} disabled={again.pending}>{again.pending ? "Starting…" : "Practise again"}</Button>
          </div>
        </section>
        {again.error ? <p role="alert" className="text-sm text-destructive">{again.error}</p> : null}
        <ol className="space-y-3">
          {view.items.map((item) => {
            const status = item.chosen === null || item.chosen === undefined ? "Not answered" : item.is_correct ? "Correct" : "Incorrect";
            return (
              <li
                key={item.position}
                className={cn(
                  "space-y-3 rounded-2xl border border-l-4 bg-card p-4 text-sm",
                  status === "Correct" ? "border-l-primary" : status === "Incorrect" ? "border-l-destructive" : "border-l-muted-foreground/40",
                )}
                data-testid="practice-result"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium">{item.position}. {item.stem ?? "This question was removed after you started."}</p>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                    status === "Correct" ? "bg-primary/10 text-primary" : status === "Incorrect" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>{status}</span>
                </div>
                {item.options ? (
                  <ul className="space-y-1.5">
                    {item.options.map((option, i) => (
                      <li key={i} className={cn("flex gap-2 rounded-lg px-3 py-2",
                        i === item.correct_index ? "bg-primary/10 font-medium text-primary" : i === item.chosen ? "bg-destructive/10 text-destructive" : "bg-muted/50")}>
                        <span className="font-semibold">{LETTERS[i]}.</span>
                        <span>{option}{i === item.correct_index ? " (correct answer)" : i === item.chosen ? " (your answer)" : ""}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {item.explanation ? <p className="text-muted-foreground whitespace-pre-line">{item.explanation}</p> : null}
                {item.source_page ? <p className="text-xs text-muted-foreground">Page {item.source_page} of the notes</p> : null}
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
      </div>
    );
  }

  const item = view.items[current];
  const last = current === view.items.length - 1;
  return (
    <form
      className="grid gap-5 lg:grid-cols-[1fr_16rem] lg:items-start"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="min-w-0 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <p className="font-medium" aria-live="polite">Question {current + 1} of {view.items.length}</p>
            <p className="text-muted-foreground">{answered} answered</p>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${(answered / view.items.length) * 100}%` }} />
          </div>
        </div>

        <QuestionGrid className="lg:hidden" items={view.items} answers={answers} current={current} onPick={setCurrent} />

        {item ? (
          <fieldset key={item.id} className="space-y-4 rounded-3xl border bg-card p-5 sm:p-7" data-testid="practice-question">
            <legend className="sr-only">Question {item.position}</legend>
            <p className="text-lg font-medium leading-relaxed whitespace-pre-line">{item.stem}</p>
            <div className="space-y-2">
              {(item.options ?? []).map((option, i) => {
                const chosen = answers[item.id] === i;
                return (
                  <label
                    key={i}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-2xl border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring sm:p-4 sm:text-base",
                      chosen ? "border-primary bg-primary/[0.07]" : "hover:bg-muted/60",
                    )}
                  >
                    <input
                      type="radio"
                      name={`q-${item.id}`}
                      className="sr-only"
                      checked={chosen}
                      onChange={() => setAnswers((prev) => ({ ...prev, [item.id]: i }))}
                      disabled={pending}
                    />
                    <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg border text-xs font-semibold",
                      chosen ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>{LETTERS[i]}</span>
                    <span className="pt-0.5">{option}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {/* On phones the row stays just above the bottom tab bar (4rem plus the safe area). */}
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-2 border-t bg-background/95 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <Button type="button" variant="outline" onClick={() => setCurrent((c) => Math.max(0, c - 1))} disabled={current === 0}>
            <ChevronLeft aria-hidden className="mr-1 size-4" /> Previous
          </Button>
          {last ? (
            <Button type="submit" disabled={pending}>{pending ? "Marking…" : "Submit answers"}</Button>
          ) : (
            <Button type="button" onClick={() => setCurrent((c) => Math.min(view.items.length - 1, c + 1))}>
              Next <ChevronRight aria-hidden className="ml-1 size-4" />
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
      </div>

      <aside className="hidden space-y-3 rounded-3xl border bg-card p-4 lg:block">
        <h2 className="text-sm font-semibold">Questions</h2>
        <QuestionGrid items={view.items} answers={answers} current={current} onPick={setCurrent} />
        {/* On the last question the main Submit button is shown instead. */}
        {last ? null : <Button type="submit" variant="outline" className="w-full" disabled={pending}>{pending ? "Marking…" : "Submit answers"}</Button>}
      </aside>
    </form>
  );
}

function QuestionGrid({ items, answers, current, onPick, className }: {
  items: PracticeView["items"];
  answers: Record<string, number>;
  current: number;
  onPick: (index: number) => void;
  className?: string;
}) {
  return (
    <ol className={cn("flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-5 lg:overflow-visible", className)}>
      {items.map((q, i) => {
        const done = answers[q.id] !== undefined;
        return (
          <li key={q.id} className="shrink-0">
            <button
              type="button"
              onClick={() => onPick(i)}
              aria-current={i === current ? "step" : undefined}
              aria-label={`Question ${i + 1}${done ? ", answered" : ""}`}
              data-testid="practice-nav-item"
              className={cn(
                "grid size-10 place-items-center rounded-xl border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                done ? "border-primary/40 bg-primary/10 text-primary" : "bg-background hover:bg-muted",
                i === current && "ring-2 ring-primary",
              )}
            >
              {i + 1}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
