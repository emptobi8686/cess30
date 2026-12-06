"use server";

import { revalidatePath } from "next/cache";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { guardStudentAction } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseLeaderboardDisplay } from "@/features/quests/leaderboard-display";

/** Saves how the student appears to others; get_leaderboard applies it on the server. */
export async function setLeaderboardDisplayAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const access = await guardStudentAction("read");
  if (!access.ok) return errorState(access.error);
  const display = parseLeaderboardDisplay(formData.get("display"));
  if (!display) return errorState("Choose how you appear on the leaderboard.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("set_leaderboard_display", { p_display: display });
  if (error) {
    logServerError("leaderboard.setDisplay", error);
    return errorState("Your choice could not be saved. Please try again.");
  }
  revalidatePath("/leaderboard");
  return successState("Saved. The leaderboard now shows you as chosen.");
}
