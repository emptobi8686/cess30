"use server";

import { revalidatePath } from "next/cache";
import { LEVEL_CODES } from "@/features/academic/validation";
import { staffRpcMessage } from "@/features/staff/messages";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { accessErrorMessage, requireAdmin } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const CAPABILITIES = ["department_admin", "level_coordinator", "calendar_editor", "tutor", "tutorial_reviewer"] as const;
const LEVEL_SCOPED = ["level_coordinator", "tutor", "tutorial_reviewer"];

function revalidateStaff() {
  revalidatePath("/admin/staff");
  revalidatePath("/admin", "layout");
}

export async function grantCapabilityAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const userId = String(formData.get("userId") ?? "");
    const capability = String(formData.get("capability") ?? "");
    const levelCode = String(formData.get("levelCode") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (!UUID.test(userId)) return errorState("Choose a person.");
    if (!(CAPABILITIES as readonly string[]).includes(capability)) return errorState("Choose a role.");
    if (LEVEL_SCOPED.includes(capability) && !(LEVEL_CODES as readonly string[]).includes(levelCode)) {
      return errorState(
        capability === "tutor" ? "Choose the level they tutor." : capability === "tutorial_reviewer" ? "Choose the level they review." : "Choose the level they represent."
      );
    }
    const supabase = await createServerSupabaseClient();
    const { data: assignmentId, error } = await supabase.rpc("grant_capability", {
      p_user: userId,
      p_cap: capability,
      p_level: LEVEL_SCOPED.includes(capability) ? levelCode : null,
      p_course: null,
      p_offering: null,
      p_expires: null,
      p_reason: reason,
    });
    if (error) {
      logServerError("staff.grant", error);
      return errorState(staffRpcMessage(error, "The role could not be granted."));
    }
    // Department decision: appointed tutors publish directly, with no reviewer. An administrator
    // can still switch an individual tutor to review on the Staff page (logged with a reason).
    let tutorPublishes = false;
    if (capability === "tutor" && typeof assignmentId === "string") {
      const { error: publishError } = await supabase.rpc("set_tutor_publishing", {
        p_assignment: assignmentId, p_may_publish: true, p_reason: "Tutors publish directly (department default)",
      });
      if (publishError) logServerError("staff.grant.tutorPublishing", publishError);
      else tutorPublishes = true;
    }
    revalidateStaff();
    return successState(
      capability === "department_admin"
        ? "Department administrator grant created. Another administrator must approve it."
        : capability === "calendar_editor"
          ? "Calendar editor appointed until the end of the session."
          : capability === "tutor"
            ? tutorPublishes
              ? `Tutor for level ${levelCode} appointed. They publish directly to level ${levelCode}.`
              : `Tutor for level ${levelCode} appointed. Their uploads need review until you allow direct publishing below.`
            : capability === "tutorial_reviewer"
              ? `Tutorial reviewer for level ${levelCode} appointed. They review tutorials but cannot edit or publish them.`
              : `Course representative for level ${levelCode} appointed.`
    );
  } catch (error) {
    return errorState(accessErrorMessage(error, "The role could not be granted."));
  }
}

export async function approveCapabilityAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const id = String(formData.get("assignmentId") ?? "");
    if (!UUID.test(id)) return errorState("Invalid assignment.");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("approve_capability", { p_id: id });
    if (error) {
      logServerError("staff.approve", error);
      return errorState(staffRpcMessage(error, "The grant could not be approved."));
    }
    revalidateStaff();
    return successState("Approved.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The grant could not be approved."));
  }
}

export async function revokeCapabilityAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const id = String(formData.get("assignmentId") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (!UUID.test(id)) return errorState("Invalid assignment.");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("revoke_capability", { p_id: id, p_reason: reason || "Removed by administrator" });
    if (error) {
      logServerError("staff.revoke", error);
      return errorState(staffRpcMessage(error, "The role could not be removed."));
    }
    revalidateStaff();
    return successState("Removed.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The role could not be removed."));
  }
}

/** Trust a tutor to publish to their own level without review, or withdraw it. Logged with the reason. */
export async function setTutorPublishingAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const id = String(formData.get("assignmentId") ?? "");
    const mayPublish = String(formData.get("mayPublish") ?? "") === "true";
    const reason = String(formData.get("reason") ?? "").trim();
    if (!UUID.test(id)) return errorState("Invalid assignment.");
    if (reason.length < 8) return errorState("Give a reason of at least 8 characters.");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("set_tutor_publishing", { p_assignment: id, p_may_publish: mayPublish, p_reason: reason });
    if (error) {
      logServerError("staff.tutorPublishing", error);
      return errorState(staffRpcMessage(error, "Publishing rights could not be changed."));
    }
    revalidateStaff();
    return successState(mayPublish ? "Allowed to publish directly." : "Their tutorials need review again.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "Publishing rights could not be changed."));
  }
}
