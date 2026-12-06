"use client";

import { useActionState } from "react";
import { FormStatus } from "@/components/shared/form-status";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { reportProblemAction } from "@/features/reports/actions";
import { REPORT_KINDS, REPORT_KIND_LABELS, type ReportKind } from "@/features/reports/core";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

export function ReportProblemForm({
  kind,
  lectureId,
  lectureLabel,
  pagePath,
}: {
  kind: ReportKind;
  lectureId: string | null;
  lectureLabel: string | null;
  pagePath: string | null;
}) {
  const [state, action, pending] = useActionState(reportProblemAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-4">
      {lectureId ? <input type="hidden" name="lectureId" value={lectureId} /> : null}
      {pagePath ? <input type="hidden" name="pagePath" value={pagePath} /> : null}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What is it about?</legend>
        {REPORT_KINDS.map((k) => (
          <label key={k} className="flex items-start gap-2 text-sm">
            <input type="radio" name="kind" value={k} defaultChecked={k === kind} className="mt-1" />
            {REPORT_KIND_LABELS[k]}
          </label>
        ))}
      </fieldset>
      {lectureLabel ? <p className="text-sm text-muted-foreground">About: {lectureLabel}</p> : null}
      <div className="space-y-1.5">
        <Label htmlFor="report-details">What is wrong?</Label>
        <Textarea id="report-details" name="details" required minLength={10} maxLength={2000} rows={5}
          placeholder="e.g. The Tuesday CVE201 lecture is listed in LT1 but it holds in LT2." />
        <p className="text-xs text-muted-foreground">Timetable and academic reports go to your course representative and the administrators. App problems go to the administrators. Do not include passwords or other private details.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send report"}</Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
