import "server-only";

import { AUDIENCE_SELECT } from "@/features/audiences/schema";
import { requireTutorialAuthor, requireTutorialReviewer } from "@/lib/auth/guards";
import type { AccessContext } from "@/lib/auth/access";
import { engagementMap, type Engagement } from "@/features/tutorials/workspace";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type TutorialRow = {
  id: string;
  title: string;
  description: string | null;
  topic: string;
  course_id: string | null;
  level_code: string | null;
  source_type: string;
  /** Null for uploaded videos and PDFs. */
  provider: "youtube" | "vimeo" | "other_allowlisted" | null;
  provider_video_id: string | null;
  external_url: string | null;
  content_type: "video_link" | "video_file" | "pdf" | "images";
  material_kind: "lecture_notes" | "past_questions" | "reference" | "practice" | "other" | null;
  storage_provider: "supabase" | "r2" | null;
  storage_path: string | null;
  file_size_bytes: number | null;
  page_count: number | null;
  upload_status: "none" | "pending" | "uploaded" | "failed";
  upload_error: string | null;
  allow_download: boolean;
  embed_allowed: boolean;
  creator_name: string | null;
  provider_name: string | null;
  duration_seconds: number | null;
  learning_objectives: string[];
  status: string;
  review_status: string;
  is_ai_generated: boolean;
  ai_tool: string | null;
  ai_disclosure: string | null;
  academic_reviewer_id: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  link_status: string;
  created_by: string;
  published_at: string | null;
  tutorial_audiences?: Array<{ audience_kind: string; level_code: string | null; course_id: string | null; offering_id: string | null }>;
};

export const TUTORIAL_SELECT = `id, title, description, topic, course_id, level_code, source_type, provider, provider_video_id, external_url,
  embed_allowed, creator_name, provider_name, duration_seconds, learning_objectives, status, review_status, is_ai_generated, ai_tool,
  ai_disclosure, academic_reviewer_id, reviewed_at, review_notes, link_status, created_by, published_at,
  content_type, material_kind, storage_provider, storage_path, file_size_bytes, page_count, upload_status, upload_error, allow_download,
  tutorial_audiences ( ${AUDIENCE_SELECT} )`;

async function workspaceAccess(): Promise<AccessContext> {
  try {
    return await requireTutorialAuthor();
  } catch {
    return requireTutorialReviewer();
  }
}

export async function getTutorialAdminList(tab: string): Promise<TutorialRow[]> {
  const supabase = await createServerSupabaseClient();
  if (tab === "review") {
    await requireTutorialReviewer();
    const { data: ids } = await supabase.rpc("tutorial_review_queue_ids");
    const list = ((ids ?? []) as unknown as string[]).filter(Boolean);
    if (list.length === 0) return [];
    const { data, error } = await supabase.from("tutorials").select(TUTORIAL_SELECT).in("id", list).order("updated_at");
    if (error) throw new Error("Could not load tutorials.");
    return (data ?? []) as unknown as TutorialRow[];
  }
  const access = await requireTutorialAuthor();
  let query = supabase.from("tutorials").select(TUTORIAL_SELECT).order("created_at", { ascending: false });
  if (tab === "links") query = query.in("link_status", ["broken", "unavailable_embed"]);
  else if (tab === "mine") query = query.eq("created_by", access.userId).neq("status", "removed");
  else if (tab === "failed") query = query.eq("upload_status", "failed");
  else query = query.eq("status", tab);
  if (!access.isAdmin) {
    const { data: ids } = await supabase.rpc("managed_tutorial_ids");
    query = query.in("id", ((ids ?? []) as unknown as string[]).filter(Boolean));
  }
  const { data, error } = await query;
  if (error) throw new Error("Could not load tutorials.");
  return (data ?? []) as unknown as TutorialRow[];
}

export async function getTutorialAdmin(
  id: string
): Promise<{ tutorial: TutorialRow; reviewerName: string | null; userId: string; canEdit: boolean } | null> {
  const access = await workspaceAccess();
  const supabase = await createServerSupabaseClient();
  const [{ data: manage }, { data: review }] = await Promise.all([
    supabase.rpc("can_manage_tutorial", { p_id: id }),
    supabase.rpc("can_review_tutorial", { p_id: id }),
  ]);
  if (manage !== true && review !== true) return null;
  const { data } = await supabase.from("tutorials").select(TUTORIAL_SELECT).eq("id", id).maybeSingle();
  if (!data) return null;
  const tutorial = data as unknown as TutorialRow;
  return { tutorial, reviewerName: await reviewerName(tutorial.academic_reviewer_id), userId: access.userId, canEdit: manage === true };
}

/** Reviewer display name via the service role (reviewer profiles are not readable by every staff member). */
export async function reviewerName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const { createAdminSupabaseClient } = await import("@/lib/supabase/admin");
  const { data } = await createAdminSupabaseClient().from("profiles").select("full_name").eq("id", id).maybeSingle();
  return data?.full_name ?? null;
}

/** Save and completion counts for tutorials the caller manages (counts only, never who). */
export async function getTutorialEngagement(ids: string[]): Promise<Map<string, Engagement>> {
  if (ids.length === 0) return new Map();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("tutorial_engagement", { p_ids: ids.slice(0, 200) });
  if (error) return new Map();
  return engagementMap(data as Array<{ tutorial_id: string; saves: number; completions: number }>);
}

/** Levels where the signed-in tutor may publish without review (admins grant this). */
export async function getTrustedTutorLevels(userId: string): Promise<string[]> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.from("staff_assignments")
    .select("level_code, expires_at")
    .eq("user_id", userId).eq("capability", "tutor").eq("status", "active").eq("may_publish", true).is("revoked_at", null);
  const now = Date.now();
  return (data ?? [])
    .filter((row) => row.level_code && (!row.expires_at || Date.parse(row.expires_at) > now))
    .map((row) => row.level_code as string);
}

export async function getOpenTutorialReports() {
  const access = await workspaceAccess();
  // Reports are handled by course representatives and administrators, not tutors.
  if (!access.isStaff) return [];
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("tutorial_reports")
    .select("id, tutorial_id, reason, details, created_at, tutorials ( title )")
    .eq("status", "open").order("created_at");
  if (error) throw new Error("Could not load reports.");
  return (data ?? []) as unknown as Array<{ id: string; tutorial_id: string; reason: string; details: string | null; tutorials: { title: string } | null }>;
}
