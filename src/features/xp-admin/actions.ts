"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { accessErrorMessage, requireAdmin } from "@/lib/auth/guards";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { confirmsResetAll, parseXpReason, RESET_ALL_PHRASE } from "./xp";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh() {
  for (const path of ["/admin/quests/xp", "/leaderboard", "/quests", "/dashboard"]) revalidatePath(path);
}

function entries(n: number) {
  return `${n} ${n === 1 ? "entry" : "entries"}`;
}

/** Remove one XP entry (it stops counting; the record is kept and can be restored). */
export async function removeXpAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const id = String(formData.get("entryId") ?? "");
    if (!UUID.test(id)) return errorState("Choose an XP entry.");
    const reason = parseXpReason(formData.get("reason"));
    if (!reason.ok) return errorState(reason.error);
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("admin_remove_xp", { p_entry_ids: [id], p_reason: reason.value });
    if (error) {
      console.error("XP removal failed.", { code: error.code });
      return errorState("The XP could not be removed. Try again.");
    }
    refresh();
    return data ? successState("Removed. You can undo this under Recently removed.") : errorState("That XP was already removed.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The XP could not be removed."));
  }
}

/** Reset one student's XP, or everyone's when no student is given (needs the typed phrase). */
export async function resetXpAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const studentId = String(formData.get("studentId") ?? "");
    const everyone = studentId === "";
    if (!everyone && !UUID.test(studentId)) return errorState("Choose a student.");
    if (everyone && !confirmsResetAll(formData.get("confirm"))) return errorState(`Type ${RESET_ALL_PHRASE} to confirm.`);
    const reason = parseXpReason(formData.get("reason"));
    if (!reason.ok) return errorState(reason.error);
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("admin_reset_xp", { p_user: everyone ? null : studentId, p_reason: reason.value });
    if (error) {
      console.error("XP reset failed.", { code: error.code });
      return errorState("The XP could not be reset. Try again.");
    }
    refresh();
    const n = Number(data ?? 0);
    return n > 0 ? successState(`Reset: ${entries(n)} removed. You can undo this under Recently removed.`) : errorState("There was no XP to reset.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The XP could not be reset."));
  }
}

/** Undo one removal or reset. */
export async function restoreXpAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const batch = String(formData.get("batch") ?? "");
    if (!UUID.test(batch)) return errorState("Choose a removal to undo.");
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("admin_restore_xp", { p_batch: batch });
    if (error) {
      console.error("XP restore failed.", { code: error.code });
      return errorState("The XP could not be restored. Try again.");
    }
    refresh();
    const n = Number(data ?? 0);
    return n > 0
      ? successState(`Restored ${entries(n)}.`)
      : errorState("Nothing was restored: the student has already earned that quest's XP again.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The XP could not be restored."));
  }
}
