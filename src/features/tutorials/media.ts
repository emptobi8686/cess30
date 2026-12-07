import "server-only";

/**
 * Short-lived links to a tutorial's file, made on the server after the page has loaded the
 * tutorial through RLS (so the student is already known to be allowed to see it).
 *
 * A signed URL works for anyone who has it until it expires; it is not single-use. That is why
 * the expiry is short and the URL is never stored.
 */
import { IMAGE_EXT, type ImageMime } from "@/features/tutorials/material-file";
import { r2Config, r2SignedUrl } from "@/lib/storage/r2";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { TutorialRow } from "./queries";

const PDF_TTL_SECONDS = 60 * 60;
/** Long enough to watch a long lecture without the link expiring mid-way. */
const VIDEO_TTL_SECONDS = 4 * 60 * 60;

export type SetImage = { id: string; url: string; downloadUrl: string | null; width: number | null; height: number | null };

export type MaterialMedia =
  | { kind: "pdf"; url: string; downloadUrl: string | null }
  | { kind: "images"; images: SetImage[] }
  | { kind: "video"; url: string }
  | { kind: "unavailable"; reason: string }
  | null;

function downloadName(title: string, ext: string): string {
  const base = title.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "tutorial";
  return `${base}.${ext}`;
}

type ImageRow = { id: string; storage_provider: "supabase" | "r2"; storage_path: string; file_mime: ImageMime; width: number | null; height: number | null };

/**
 * Links to every image of a set, in order. The rows are read with the viewer's own session, so
 * RLS only returns them to people who manage the set or can see the published tutorial.
 */
async function imagesFor(t: TutorialRow): Promise<MaterialMedia> {
  if (t.upload_status !== "uploaded") return { kind: "unavailable", reason: "These images are not available yet." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("tutorial_images")
    .select("id, storage_provider, storage_path, file_mime, width, height").eq("tutorial_id", t.id).order("position");
  const rows = (data ?? []) as ImageRow[];
  if (error || rows.length === 0) return { kind: "unavailable", reason: "These images could not be opened. Try again shortly." };
  const config = r2Config();
  const bucket = supabase.storage.from("tutorial-files");
  const images = await Promise.all(rows.map(async (row, index): Promise<SetImage | null> => {
    const name = downloadName(`${t.title} ${index + 1}`, IMAGE_EXT[row.file_mime]);
    const base = { id: row.id, width: row.width, height: row.height };
    if (row.storage_provider === "r2") {
      if (!config) return null;
      return {
        ...base,
        url: r2SignedUrl(config, { method: "GET", key: row.storage_path, expiresIn: PDF_TTL_SECONDS }),
        downloadUrl: t.allow_download ? r2SignedUrl(config, { method: "GET", key: row.storage_path, expiresIn: PDF_TTL_SECONDS, downloadAs: name }) : null,
      };
    }
    const [view, download] = await Promise.all([
      bucket.createSignedUrl(row.storage_path, PDF_TTL_SECONDS),
      t.allow_download ? bucket.createSignedUrl(row.storage_path, PDF_TTL_SECONDS, { download: name }) : Promise.resolve(null),
    ]);
    if (view.error || !view.data?.signedUrl) return null;
    return { ...base, url: view.data.signedUrl, downloadUrl: download && !download.error ? download.data?.signedUrl ?? null : null };
  }));
  if (images.some((i) => i === null)) return { kind: "unavailable", reason: "These images are temporarily unavailable. Try again shortly." };
  return { kind: "images", images: images as SetImage[] };
}

export async function mediaFor(t: TutorialRow): Promise<MaterialMedia> {
  if (t.content_type === "video_link") return null;
  if (t.content_type === "images") return imagesFor(t);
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
