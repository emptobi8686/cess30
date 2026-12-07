/**
 * Tutorial materials: video links, uploaded videos, PDFs and image sets. Pure helpers for the student feed
 * and the viewers, so they are unit-tested.
 */

export type ContentType = "video_link" | "video_file" | "pdf" | "images";
export type MaterialKind = "lecture_notes" | "past_questions" | "reference" | "practice" | "other";

export const MATERIAL_KIND_LABELS: Record<MaterialKind, string> = {
  lecture_notes: "Lecture notes",
  past_questions: "Past questions",
  reference: "Reference",
  practice: "Practice questions",
  other: "PDF",
};

/**
 * Feed filter chips: All / Videos / Lecture notes (PDF or images) / PDFs (every other PDF kind) /
 * Images (every image set, whatever its kind).
 */
export const FEED_TYPES = ["all", "videos", "notes", "pdfs", "images"] as const;
export type FeedType = (typeof FEED_TYPES)[number];
export const FEED_TYPE_LABELS: Record<FeedType, string> = { all: "All", videos: "Videos", notes: "Lecture notes", pdfs: "PDFs", images: "Images" };

export function parseFeedType(value: unknown): FeedType {
  return typeof value === "string" && (FEED_TYPES as readonly string[]).includes(value) ? (value as FeedType) : "all";
}

type Typed = { content_type: ContentType; material_kind: MaterialKind | null };

export function matchesFeedType(t: Typed, type: FeedType): boolean {
  switch (type) {
    case "all": return true;
    case "videos": return isVideo(t);
    case "notes": return (t.content_type === "pdf" || t.content_type === "images") && t.material_kind === "lecture_notes";
    case "pdfs": return t.content_type === "pdf" && t.material_kind !== "lecture_notes";
    case "images": return t.content_type === "images";
  }
}

/** Short label shown on a card: "Video", "Lecture notes", "Past questions"... */
export function materialLabel(t: Typed): string {
  if (isVideo(t)) return "Video";
  if (t.content_type === "images") return t.material_kind && t.material_kind !== "other" ? MATERIAL_KIND_LABELS[t.material_kind] : "Images";
  return t.material_kind ? MATERIAL_KIND_LABELS[t.material_kind] : "PDF";
}

export function isVideo(t: { content_type: ContentType }): boolean {
  return t.content_type === "video_link" || t.content_type === "video_file";
}

const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** Published within the last seven days. */
export function isNew(publishedAt: string | null, now: Date = new Date()): boolean {
  if (!publishedAt) return false;
  const at = Date.parse(publishedAt);
  return Number.isFinite(at) && at <= now.getTime() && now.getTime() - at < NEW_FOR_MS;
}

/** YouTube's own still for a linked video; uploaded videos, PDFs and image sets have none. */
export function thumbnailFor(t: { content_type: ContentType; provider: string | null; provider_video_id: string | null }): string | null {
  if (t.content_type === "video_link" && t.provider === "youtube" && t.provider_video_id && /^[A-Za-z0-9_-]{11}$/.test(t.provider_video_id)) {
    return `https://i.ytimg.com/vi/${t.provider_video_id}/mqdefault.jpg`;
  }
  return null;
}

export function formatBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}

export function formatDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/** Secondary line on a card, built only from facts the row actually has. */
export function cardMeta(t: Typed & { duration_seconds: number | null; page_count: number | null; file_size_bytes: number | null }): string[] {
  const parts: string[] = [];
  if (t.content_type === "images") {
    if (t.page_count) parts.push(t.page_count === 1 ? "1 image" : `${t.page_count} images`);
  } else if (t.content_type === "pdf") {
    if (t.page_count) parts.push(t.page_count === 1 ? "1 page" : `${t.page_count} pages`);
    const size = formatBytes(t.file_size_bytes);
    if (size) parts.push(size);
  } else {
    const duration = formatDuration(t.duration_seconds);
    if (duration) parts.push(duration);
  }
  return parts;
}

/** Where to resume a video: the saved second, unless the student had nearly finished. */
export function resumeAt(lastPosition: number | null | undefined, duration: number): number {
  if (!lastPosition || lastPosition < 5) return 0;
  if (duration > 0 && lastPosition >= duration - 10) return 0;
  return Math.floor(lastPosition);
}

/** Page (or image) to reopen a PDF or image set at, kept within it. */
export function resumePage(lastPage: number | null | undefined, pageCount: number): number {
  if (!lastPage || lastPage < 1) return 1;
  return Math.min(Math.floor(lastPage), Math.max(1, pageCount));
}

/** Discrete zoom steps for the PDF viewer. */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
export function nextZoom(current: number, direction: 1 | -1): number {
  const index = ZOOM_STEPS.findIndex((z) => z >= current - 1e-9);
  const at = index === -1 ? ZOOM_STEPS.length - 1 : index;
  const exact = Math.abs(ZOOM_STEPS[at] - current) < 1e-9;
  const target = direction === 1 ? (exact ? at + 1 : at) : at - 1;
  return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, target))];
}
