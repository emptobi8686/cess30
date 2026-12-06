"use client";

import { useAnnouncedActionState } from "@/components/shared/action-toast";
import { FormStatus } from "@/components/shared/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveReportAction } from "@/features/reports/actions";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

export function ResolveReportForm({ reportId }: { reportId: string }) {
  const [state, action, pending] = useAnnouncedActionState(resolveReportAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <Input name="note" maxLength={1000} placeholder="Reply to the student (needed to dismiss)" aria-label="Reply to the student" className="max-w-sm" />
      <Button type="submit" name="decision" value="resolved" size="sm" disabled={pending}>Mark fixed</Button>
      <Button type="submit" name="decision" value="dismissed" size="sm" variant="ghost" disabled={pending}>Dismiss</Button>
      <FormStatus state={state} errorsOnly />
    </form>
  );
}
