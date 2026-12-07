/**
 * Uploaded tutorial files. Pure checks shared by the browser (before uploading) and the server
 * (after uploading, against the stored bytes, which the browser cannot fake).
 */

export const MATERIAL_BUCKET = "tutorial-files";
export const PDF_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 1024 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** Images in one set (tutorial_images.position runs 1..20). */
export const IMAGE_MAX_COUNT = 20;

export type UploadKind = "pdf" | "video_file" | "image";
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

/** File name ending for each accepted image type. */
export const IMAGE_EXT: Record<ImageMime, "jpg" | "png" | "webp"> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const EXT_MIME: Record<string, ImageMime> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** tutorials.content_type for each kind of upload. */
export function contentTypeFor(kind: UploadKind): "pdf" | "video_file" | "images" {
  return kind === "image" ? "images" : kind;
}

/** The image type a picked file claims, from its MIME type or, when the phone sends none, its name. */
export function claimedImageMime(file: { type: string; name?: string }): ImageMime | null {
  const type = file.type.split(";")[0].trim().toLowerCase();
  if (type === "image/jpeg" || type === "image/png" || type === "image/webp") return type;
  if (type === "image/jpg" || type === "image/pjpeg") return "image/jpeg";
  if (type !== "") return null;
  const ext = (file.name ?? "").toLowerCase().split(".").pop() ?? "";
  return EXT_MIME[ext] ?? null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function checkMaterialFile(kind: UploadKind, file: { type: string; size: number; name?: string }): { ok: true } | { ok: false; error: string } {
  const type = file.type.split(";")[0].trim().toLowerCase();
  const name = (file.name ?? "").toLowerCase();
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "That file is empty." };
  if (kind === "pdf") {
    if (type !== "application/pdf" && !(type === "" && name.endsWith(".pdf"))) return { ok: false, error: "Choose a PDF file." };
    if (file.size > PDF_MAX_BYTES) return { ok: false, error: "PDFs can be up to 50 MB." };
  } else if (kind === "image") {
    if (!claimedImageMime(file)) return { ok: false, error: "Choose JPG, PNG or WebP images." };
    if (file.size > IMAGE_MAX_BYTES) return { ok: false, error: "Each image can be up to 10 MB." };
  } else {
    if (type !== "video/mp4" && !(type === "" && name.endsWith(".mp4"))) return { ok: false, error: "Choose an MP4 video." };
    if (file.size > VIDEO_MAX_BYTES) return { ok: false, error: "Videos can be up to 1 GB. Compress it or split it into parts." };
  }
  return { ok: true };
}

/** "%PDF-" at the very start. */
export function looksLikePdf(head: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => head[i] === b);
}

/** MP4 files start with a box whose type, at bytes 4–7, is "ftyp". */
export function looksLikeMp4(head: Uint8Array): boolean {
  return [0x66, 0x74, 0x79, 0x70].every((b, i) => head[4 + i] === b);
}

/**
 * What an image really is, from its first bytes: JPEG starts FF D8 FF, PNG with its 8-byte
 * signature, WebP with "RIFF" then "WEBP" at bytes 8-11. Null for anything else.
 */
export function sniffImageMime(head: Uint8Array): ImageMime | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b)) return "image/png";
  if ([0x52, 0x49, 0x46, 0x46].every((b, i) => head[i] === b) && [0x57, 0x45, 0x42, 0x50].every((b, i) => head[8 + i] === b)) return "image/webp";
  return null;
}

/** New random image name inside the tutorial's own folder, ending in the image's type. */
export function planImagePath(tutorialId: string, mime: ImageMime, random: () => string = () => crypto.randomUUID()): string {
  return `${tutorialId}/${random()}.${IMAGE_EXT[mime]}`;
}

/** The image type of a path we would have planned for this tutorial, or null. */
export function imagePathMime(tutorialId: string, path: string): ImageMime | null {
  const match = new RegExp(`^${UUID}/${UUID}\\.(jpg|png|webp)$`).exec(path);
  if (!match || !path.startsWith(`${tutorialId}/`)) return null;
  return EXT_MIME[match[1]];
}

/** New random file name inside the tutorial's own folder. */
export function planMaterialPath(tutorialId: string, kind: "pdf" | "video_file", random: () => string = () => crypto.randomUUID()): string {
  return `${tutorialId}/${random()}.${kind === "pdf" ? "pdf" : "mp4"}`;
}

/** True when the path is a file name we would have planned for this tutorial. */
export function isMaterialPath(tutorialId: string, kind: "pdf" | "video_file", path: string): boolean {
  return new RegExp(`^${UUID}/${UUID}\\.${kind === "pdf" ? "pdf" : "mp4"}$`).test(path) && path.startsWith(`${tutorialId}/`);
}
