"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { reviewFlashcardAction } from "@/features/ai-study/actions";
import type { FlashcardDraft } from "@/features/ai-study/queries";

export function FlashcardReview({ card }: { card: FlashcardDraft }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const decide = (input: unknown) =>
    start(async () => {
      setError(null);
      const result = await reviewFlashcardAction(card.id, input);
      if (!result.ok) setError(result.error);
    });

  return (
    <article className="space-y-3 rounded-md border border-border p-4 text-sm" data-testid="ai-flashcard">
      <div className="flex flex-wrap items-center gap-2">
        {card.status === "approved" ? <Badge>Published</Badge> : <Badge variant="outline">Draft</Badge>}
        <Badge variant="outline">Page {card.source_page}</Badge>
      </div>
      {editing ? (
        <form
          action={(form) => decide({ decision: "approved", edits: { front: String(form.get("front") ?? ""), back: String(form.get("back") ?? "") } })}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <Label htmlFor={`front-${card.id}`}>Front</Label>
            <Textarea id={`front-${card.id}`} name="front" defaultValue={card.front} maxLength={300} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`back-${card.id}`}>Back</Label>
            <Textarea id={`back-${card.id}`} name="back" defaultValue={card.back} maxLength={1000} required />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending}>{card.status === "approved" ? "Save" : "Save and publish"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          <p className="font-medium whitespace-pre-line">{card.front}</p>
          <p className="text-muted-foreground whitespace-pre-line">{card.back}</p>
          <div className="flex flex-wrap gap-2">
            {card.status === "draft" ? (
              <Button type="button" size="sm" disabled={pending} onClick={() => decide({ decision: "approved" })}>Publish</Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>Edit</Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => decide({ decision: "rejected" })}>{card.status === "approved" ? "Remove" : "Reject"}</Button>
          </div>
        </>
      )}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </article>
  );
}
