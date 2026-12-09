"use client";

import { useActionState } from "react";
import { FormStatus } from "@/components/shared/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveTutorialAction,
  publishTutorialAction,
  removeTutorialAction,
  resolveTutorialReportAction,
  reviewTutorialAction,
  selfPublishTutorialAction,
  moveToDraftAction,
  submitForReviewAction,
} from "@/features/tutorials/actions";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

function Simple({ id, label, action: fn, variant }: { id: string; label: string; action: typeof publishTutorialAction; variant?: "outline" }) {
  const [state, action, pending] = useActionState(fn, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="tutorialId" value={id} />
      <Button type="submit" size="sm" variant={variant ?? "default"} disabled={pending}>{label}</Button>
      <FormStatus state={state} />
    </form>
  );
}

export function TutorialStatusControls({
  id,
  status,
  reviewStatus,
  canRemove = true,
  canSelfPublish = false,
  sourceOnly = false,
}: {
  id: string;
  status: string;
  reviewStatus: string;
  /** Taking a tutorial down is for course representatives and administrators. */
  canRemove?: boolean;
  /** The author is a trusted tutor at this level, or an administrator. */
  canSelfPublish?: boolean;
  /** A study-aids source file: the database refuses to publish it, so publishing is not offered. */
  sourceOnly?: boolean;
}) {
  const [removeState, remove, removing] = useActionState(removeTutorialAction, IDLE_ACTION_STATE);
  if (status === "removed") return <p className="text-sm text-muted-foreground">Removed.</p>;
  if (sourceOnly && status !== "published") {
    return <p className="text-sm text-muted-foreground">Source only: this file is never published to students. They only get the questions and flashcards made from it.</p>;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        {status === "draft" ? <Simple id={id} label="Send for review" action={submitForReviewAction} variant="outline" /> : null}
        {status !== "published" && reviewStatus === "approved" ? <Simple id={id} label="Publish" action={publishTutorialAction} /> : null}
        {status === "published" ? <Simple id={id} label="Withdraw" action={archiveTutorialAction} variant="outline" /> : null}
        {status === "archived" ? <Simple id={id} label="Move back to drafts" action={moveToDraftAction} variant="outline" /> : null}
        {canSelfPublish && reviewStatus !== "approved" ? <Simple id={id} label="Publish" action={selfPublishTutorialAction} /> : null}
      </div>
      {/* Publishing re-renders this as published, which unmounts the Publish form and its message. */}
      {status === "published" ? <p role="status" className="text-sm text-primary">Published. Students in the audience can see it.</p> : null}
      {canSelfPublish ? (
        <p className="text-xs text-muted-foreground">When you publish, students it is meant for see it straight away and get a notification.</p>
      ) : status === "archived" ? (
        <p className="text-xs text-muted-foreground">Withdrawn: students cannot see it. Move it back to drafts to change it or publish it again.</p>
      ) : null}
      {canRemove ? <form action={remove} className="space-y-2 rounded-lg border border-destructive/30 p-3">
        <input type="hidden" name="tutorialId" value={id} />
        <Label htmlFor={`tu-remove-${id}`}>Take down</Label>
        <Input id={`tu-remove-${id}`} name="reason" minLength={8} maxLength={500} required placeholder="Reason" />
        <Button type="submit" size="sm" variant="destructive" disabled={removing}>Remove</Button>
        <FormStatus state={removeState} />
      </form> : null}
    </div>
  );
}

export function ReviewPanel({ id }: { id: string }) {
  const [state, action, pending] = useActionState(reviewTutorialAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="tutorialId" value={id} />
      <Label htmlFor={`review-${id}`}>Review notes (required)</Label>
      <Textarea id={`review-${id}`} name="notes" minLength={8} maxLength={1000} required placeholder="What you checked, for example against the CEE201 lecture notes" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approved" size="sm" disabled={pending}>Approve</Button>
        <Button type="submit" name="decision" value="changes_requested" size="sm" variant="outline" disabled={pending}>Request changes</Button>
        <Button type="submit" name="decision" value="rejected" size="sm" variant="ghost" disabled={pending}>Reject</Button>
      </div>
      <FormStatus state={state} />
    </form>
  );
}

export function ResolveTutorialReport({ reportId }: { reportId: string }) {
  const [state, action, pending] = useActionState(resolveTutorialReportAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <Input name="note" placeholder="Note (8+ characters to dismiss)" maxLength={500} className="max-w-xs" aria-label="Resolution note" />
      <Button type="submit" name="decision" value="actioned" size="sm" disabled={pending}>Mark fixed</Button>
      <Button type="submit" name="decision" value="dismissed" size="sm" variant="ghost" disabled={pending}>Dismiss</Button>
      <FormStatus state={state} />
    </form>
  );
}
