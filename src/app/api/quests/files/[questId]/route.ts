import { NextResponse } from "next/server";
import { QUEST_FILE_BUCKET } from "@/features/quests/quest-file";
import { logServerError } from "@/lib/errors";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound() {
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/quests/files/{questId}
 * Opens the picture or PDF attached to a quest (062). The caller's own row-level security decides
 * whether they can see the quest; the file is then served through a one-minute signed link to the
 * private bucket.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/quests/files/[questId]">) {
  const { questId } = await ctx.params;
  if (!UUID.test(questId)) return notFound();

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return notFound();

  const { data: quest } = await supabase.from("quests").select("attachment_path").eq("id", questId).maybeSingle();
  const path = (quest as { attachment_path?: string | null } | null)?.attachment_path;
  if (!path) return notFound();

  const { data: signed, error } = await createAdminSupabaseClient().storage.from(QUEST_FILE_BUCKET).createSignedUrl(path, 60);
  if (error || !signed) {
    logServerError("quests.signQuestFile", error ?? new Error("no signed url"));
    return new NextResponse("The file is unavailable right now.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const response = NextResponse.redirect(signed.signedUrl, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
