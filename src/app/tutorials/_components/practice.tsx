"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card className="h-fit" data-testid="practice-card">
      <CardHeader className="pb-2"><CardTitle className="text-base">Practice questions</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>{count} {count === 1 ? "question" : "questions"} from this material.</p>
        {last ? <p className="text-muted-foreground">Last score: {last.score}/{last.total}</p> : null}
        <Button type="button" onClick={begin} disabled={pending}>{pending ? "Starting…" : "Start practice"}</Button>
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
      </CardContent>
    </Card>
  );
}

/** The test itself, then the marked answers once submitted. */
export function PracticeTest({ view: initial }: { view: PracticeView }) {
  const [view, setView] = useState(initial);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [pending, submit] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const again = useStart(view.tutorial_id);

  const send = () => {
    const unanswered = view.items.filter((item) => answers[item.id] === undefined).length;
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
    return (
      <div className="space-y-4">
        <p role="status" className="text-lg font-semibold" data-testid="practice-score">{view.score} out of {view.total}</p>
        <ol className="space-y-3">
          {view.items.map((item) => {
            const status = item.chosen === null || item.chosen === undefined ? "Not answered" : item.is_correct ? "Correct" : "Incorrect";
            return (
              <li key={item.position} className="space-y-2 rounded-md border border-border p-4 text-sm" data-testid="practice-result">
                <p className="font-medium">{item.position}. {item.stem ?? "This question was removed after you started."}</p>
                <p className={status === "Correct" ? "font-medium text-primary" : "font-medium text-destructive"}>{status}</p>
                {item.options ? (
                  <ul className="space-y-1">
                    {item.options.map((option, i) => (
                      <li key={i} className={i === item.correct_index ? "font-medium text-primary" : undefined}>
                        {LETTERS[i]}. {option}
                        {i === item.correct_index ? " (correct answer)" : i === item.chosen ? " (your answer)" : ""}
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
        <Button type="button" onClick={again.begin} disabled={again.pending}>{again.pending ? "Starting…" : "Practise again"}</Button>
        {again.error ? <p role="alert" className="text-sm text-destructive">{again.error}</p> : null}
        <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <ol className="space-y-3">
        {view.items.map((item) => (
          <li key={item.position}>
            <fieldset className="space-y-2 rounded-md border border-border p-4 text-sm" data-testid="practice-question">
              <legend className="px-1 font-medium">{item.position}. {item.stem}</legend>
              {(item.options ?? []).map((option, i) => (
                <label key={i} className="flex items-start gap-2">
                  <input
                    type="radio"
                    name={`q-${item.id}`}
                    className="mt-0.5 h-4 w-4"
                    checked={answers[item.id] === i}
                    onChange={() => setAnswers((prev) => ({ ...prev, [item.id]: i }))}
                    disabled={pending}
                  />
                  <span>{LETTERS[i]}. {option}</span>
                </label>
              ))}
            </fieldset>
          </li>
        ))}
      </ol>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={pending}>{pending ? "Marking…" : "Submit answers"}</Button>
      <p className="text-xs text-muted-foreground">{DISCLOSURE}</p>
    </form>
  );
}
