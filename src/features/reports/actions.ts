"use server";

import { revalidatePath } from "next/cache";
import { parseReportForm, reportRpcMessage } from "@/features/reports/core";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { accessErrorMessage, guardStudentAction, requireStaff } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Any signed-in student who is not suspended (pending students can report too). */
export async function reportProblemAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const access = await guardStudentAction("read");
  if (!access.ok) return errorState(access.error);
  const parsed = parseReportForm(formData);
  if (!parsed.ok) return errorState(parsed.error);
  const { kind, details, lectureId, pagePath } = parsed.value;
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("report_problem", {
    p_kind: kind,
    p_details: details,
    p_lecture_session_id: lectureId,
    p_course_id: null,
    p_page_path: pagePath,
  });
  if (error) {
    logServerError("reports.create", error);
    return errorState(reportRpcMessage(error, "The report could not be sent."));
  }
  revalidatePath("/settings/report");
  revalidatePath("/admin/reports");
  return successState(
    kind === "app"
      ? "Thanks. An administrator will look at it."
      : "Thanks. Your course representative and the administrators can see it."
  );
}

export async function resolveReportAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireStaff();
    const id = String(formData.get("reportId") ?? "");
    const decision = String(formData.get("decision") ?? "");
    const note = String(formData.get("note") ?? "");
    if (!UUID.test(id)) return errorState("Report not found.");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("resolve_problem_report", { p_id: id, p_decision: decision, p_note: note });
    if (error) {
      logServerError("reports.resolve", error);
      return errorState(reportRpcMessage(error, "The report could not be closed."));
    }
    revalidatePath("/admin/reports");
    return successState(decision === "resolved" ? "Marked fixed." : "Dismissed.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The report could not be closed."));
  }
}
