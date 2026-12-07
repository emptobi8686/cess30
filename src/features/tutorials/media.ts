import "server-only";

/**
 * Short-lived links to a tutorial's file, made on the server after the page has loaded the
 * tutorial through RLS (so the student is already known to be allowed to see it).
 *
 * A signed URL works for anyone who has it until it expires; it is not single-use. That is why
 * the expiry is short and the URL is never stored.
 */
import { r2Config, r2SignedUrl } from "@/lib/storage/r2";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { TutorialRow } from "./queries";

const PDF_TTL_SECONDS = 60 * 60;
/** Long enough to watch a long lecture without the link expiring mid-way. */
const VIDEO_TTL_SECONDS = 4 * 60 * 60;

export type MaterialMedia =
  | { kind: "pdf"; url: string; downloadUrl: string | null }
  | { kind: "video"; url: string }
  | { kind: "unavailable"; reason: string }
  | null;

function downloadName(title: string, ext: string): string {
  const base = title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "tutorial";
  return `${base}.${ext}`;
}

export async function mediaFor(t: TutorialRow): Promise<MaterialMedia> {
  if (t.content_type === "video_link") return null;
  if (t.upload_status !== "uploaded" || !t.storage_path) return { kind: "unavailable", reason: "This file is not available yet." };

  if (t.content_type === "pdf" && t.storage_provider === "r2") {
    const config = r2Config();
    if (!config) return { kind: "unavailable", reason: "This PDF is temporarily unavailable." };
    return {
      kind: "pdf",
      url: r2SignedUrl(config, { method: "GET", key: t.storage_path, expiresIn: PDF_TTL_SECONDS }),
      downloadUrl: t.allow_download
        ? r2SignedUrl(config, { method: "GET", key: t.storage_path, expiresIn: PDF_TTL_SECONDS, downloadAs: downloadName(t.title, "pdf") })
        : null,
    };
  }

  if (t.content_type === "pdf") {
    // Uses the student's own session: the storage policy checks they can see this tutorial.
    const supabase = await createServerSupabaseClient();
    const bucket = supabase.storage.from("tutorial-files");
    const [view, download] = await Promise.all([
      bucket.createSignedUrl(t.storage_path, PDF_TTL_SECONDS),
      t.allow_download ? bucket.createSignedUrl(t.storage_path, PDF_TTL_SECONDS, { download: downloadName(t.title, "pdf") }) : Promise.resolve(null),
    ]);
    if (view.error || !view.data?.signedUrl) return { kind: "unavailable", reason: "This PDF could not be opened. Try again shortly." };
    return { kind: "pdf", url: view.data.signedUrl, downloadUrl: download && !download.error ? download.data?.signedUrl ?? null : null };
  }

  const config = r2Config();
  if (!config || t.storage_provider !== "r2") return { kind: "unavailable", reason: "Video playback is not set up yet." };
  return { kind: "video", url: r2SignedUrl(config, { method: "GET", key: t.storage_path, expiresIn: VIDEO_TTL_SECONDS }) };
}

/** Names of the tutors who uploaded these materials (only ones the viewer can see). */
export async function getTutorialAuthors(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("tutorial_authors", { p_ids: ids.slice(0, 100) });
  if (error) return new Map();
  return new Map(((data ?? []) as Array<{ tutorial_id: string; author_name: string }>).map((r) => [r.tutorial_id, r.author_name]));
}
