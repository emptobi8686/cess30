/**
 * Pictures and PDFs attached to a quest by the person who made it (migration 062).
 * Same file rules as quest evidence: JPG, PNG, WebP or PDF, up to 10 MB, checked again on the server.
 */
import { isEvidencePath } from "./evidence-file";

export const QUEST_FILE_BUCKET = "quest-files";

export type FileKind = "image" | "pdf";

/** "image" or "pdf" from a stored path, or null when the path is not one we made. */
export function fileKindOf(path: string | null | undefined): FileKind | null {
  if (!path || !isEvidencePath(path)) return null;
  return path.endsWith(".pdf") ? "pdf" : "image";
}

/** The original file name shown to students: no folders, no control characters, at most 120 characters. */
export function cleanFileName(name: string): string | null {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return base ? base.slice(0, 120) : null;
}
