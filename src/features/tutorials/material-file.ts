/**
 * Uploaded tutorial files. Pure checks shared by the browser (before uploading) and the server
 * (after uploading, against the stored bytes, which the browser cannot fake).
 */

export const MATERIAL_BUCKET = "tutorial-files";
export const PDF_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 1024 * 1024 * 1024;

export type UploadKind = "pdf" | "video_file";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function checkMaterialFile(kind: UploadKind, file: { type: string; size: number; name?: string }): { ok: true } | { ok: false; error: string } {
  const type = file.type.split(";")[0].trim().toLowerCase();
  const name = (file.name ?? "").toLowerCase();
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "That file is empty." };
  if (kind === "pdf") {
    if (type !== "application/pdf" && !(type === "" && name.endsWith(".pdf"))) return { ok: false, error: "Choose a PDF file." };
    if (file.size > PDF_MAX_BYTES) return { ok: false, error: "PDFs can be up to 50 MB." };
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

/** New random file name inside the tutorial's own folder. */
export function planMaterialPath(tutorialId: string, kind: UploadKind, random: () => string = () => crypto.randomUUID()): string {
  return `${tutorialId}/${random()}.${kind === "pdf" ? "pdf" : "mp4"}`;
}

/** True when the path is a file name we would have planned for this tutorial. */
export function isMaterialPath(tutorialId: string, kind: UploadKind, path: string): boolean {
  return new RegExp(`^${UUID}/${UUID}\\.${kind === "pdf" ? "pdf" : "mp4"}$`).test(path) && path.startsWith(`${tutorialId}/`);
}
