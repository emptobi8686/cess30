"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormStatus } from "@/components/shared/form-status";
import { removeXpAction, resetXpAction, restoreXpAction } from "@/features/xp-admin/actions";
import { RESET_ALL_PHRASE } from "@/features/xp-admin/xp";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

export function RemoveXpForm({ entryId, label }: { entryId: string; label: string }) {
  const [state, action, pending] = useActionState(removeXpAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="entryId" value={entryId} />
      <Input name="reason" required minLength={3} maxLength={300} placeholder="Why remove it?" aria-label={`Reason for removing ${label}`} className="h-8 w-40" />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Removing…" : "Remove"}</Button>
      <FormStatus state={state} />
    </form>
  );
}

export function ResetStudentForm({ studentId, name }: { studentId: string; name: string }) {
  const [state, action, pending] = useActionState(resetXpAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="studentId" value={studentId} />
      <Input name="reason" required minLength={3} maxLength={300} placeholder="Why reset this student?" aria-label={`Reason for resetting ${name}'s XP`} className="h-8 w-48" />
      <Button type="submit" size="sm" variant="destructive" disabled={pending}>{pending ? "Resetting…" : `Reset ${name}'s XP`}</Button>
      <FormStatus state={state} />
    </form>
  );
}

export function ResetEveryoneForm() {
  const [state, action, pending] = useActionState(resetXpAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="studentId" value="" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Input name="reason" required minLength={3} maxLength={300} placeholder="Reason, for example: New semester" aria-label="Reason for resetting everyone's XP" />
        <Input name="confirm" required placeholder={`Type ${RESET_ALL_PHRASE}`} aria-label={`Type ${RESET_ALL_PHRASE} to confirm`} autoComplete="off" />
      </div>
      <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Resetting…" : "Reset everyone's XP"}</Button>
      <FormStatus state={state} />
    </form>
  );
}

export function RestoreXpForm({ batch }: { batch: string }) {
  const [state, action, pending] = useActionState(restoreXpAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="batch" value={batch} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Undoing…" : "Undo"}</Button>
      <FormStatus state={state} />
    </form>
  );
}
