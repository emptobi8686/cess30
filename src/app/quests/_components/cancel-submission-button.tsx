"use client";

import { useAnnouncedActionState } from "@/components/shared/action-toast";
import { Button } from "@/components/ui/button";
import { cancelQuestSubmissionAction } from "@/features/quests/actions";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

export function CancelSubmissionButton({ submissionId }: { submissionId: string }) {
  const [state, action, pending] = useAnnouncedActionState(cancelQuestSubmissionAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="submissionId" value={submissionId} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {pending ? "Cancelling…" : "Cancel submission"}
      </Button>
      {state.status === "error" && state.message ? (
        <p role="status" className="text-xs text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
