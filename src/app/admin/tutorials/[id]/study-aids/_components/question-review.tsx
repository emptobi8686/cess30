"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { reviewQuestionAction } from "@/features/ai-study/actions";
import type { QuestionDraft } from "@/features/ai-study/queries";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const LETTERS = "ABCDEF";

export function QuestionReview({ question }: { question: QuestionDraft }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const q = question;

  const decide = (input: unknown) =>
    start(async () => {
      setError(null);
      const result = await reviewQuestionAction(q.id, input);
      if (!result.ok) setError(result.error);
    });

  const saveEdit = (form: FormData) => {
    const options = [0, 1, 2, 3, 4, 5].map((i) => String(form.get(`option-${i}`) ?? "").trim()).filter(Boolean);
    decide({
      decision: "approved",
      edits: {
        stem: String(form.get("stem") ?? ""),
        options,
        correct_index: Number(form.get("correct_index")),
        explanation: String(form.get("explanation") ?? ""),
        difficulty: String(form.get("difficulty") ?? ""),
      },
    });
  };

  return (
    <article className="space-y-3 rounded-md border border-border p-4 text-sm" data-testid="ai-question">
      <div className="flex flex-wrap items-center gap-2">
        {q.status === "approved" ? <Badge>Published</Badge> : <Badge variant="outline">Draft</Badge>}
        <Badge variant="outline">Page {q.source_page}</Badge>
        <Badge variant="outline">{q.difficulty}</Badge>
        {q.needs_answer_check ? <Badge variant="destructive">Check this answer</Badge> : null}
      </div>
      {editing ? (
        <form action={saveEdit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`stem-${q.id}`}>Question</Label>
            <Textarea id={`stem-${q.id}`} name="stem" defaultValue={q.stem} maxLength={1000} required />
          </div>
          {[0, 1, 2, 3, 4, 5].map((i) =>
            i < Math.max(q.options.length, 4) ? (
              <div key={i} className="space-y-1.5">
                <Label htmlFor={`opt-${q.id}-${i}`}>Option {LETTERS[i]}</Label>
                <Input id={`opt-${q.id}-${i}`} name={`option-${i}`} defaultValue={q.options[i] ?? ""} maxLength={300} />
              </div>
            ) : null,
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`correct-${q.id}`}>Correct option</Label>
              <select id={`correct-${q.id}`} name="correct_index" defaultValue={q.correct_index} className={SELECT}>
                {[...LETTERS.slice(0, Math.max(q.options.length, 4))].map((l, i) => <option key={l} value={i}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`diff-${q.id}`}>Difficulty</Label>
              <select id={`diff-${q.id}`} name="difficulty" defaultValue={q.difficulty} className={SELECT}>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`expl-${q.id}`}>Explanation</Label>
            <Textarea id={`expl-${q.id}`} name="explanation" defaultValue={q.explanation} maxLength={1500} required />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending}>{q.status === "approved" ? "Save" : "Save and publish"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          <p className="font-medium whitespace-pre-line">{q.stem}</p>
          <ol className="space-y-1">
            {q.options.map((option, i) => (
              <li key={i} className={i === q.correct_index ? "font-medium text-primary" : undefined}>
                {LETTERS[i]}. {option}
                {i === q.correct_index ? <span className="sr-only"> (correct answer)</span> : null}
                {i === q.correct_index ? <span aria-hidden> ✓</span> : null}
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground whitespace-pre-line">{q.explanation}</p>
          <div className="flex flex-wrap gap-2">
            {q.status === "draft" ? (
              <Button type="button" size="sm" disabled={pending} onClick={() => decide({ decision: "approved" })}>Publish</Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>Edit</Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => decide({ decision: "rejected" })}>{q.status === "approved" ? "Remove" : "Reject"}</Button>
          </div>
        </>
      )}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </article>
  );
}
