import {
  conceptItemSchema,
  flashcardItemSchema,
  outlineChapterSchema,
  questionItemSchema,
  type ChapterResult,
} from "./schemas";

export type Chapter = { title: string; firstPage: number; lastPage: number };

export const MAX_CHAPTER_PAGES = 60;
const FALLBACK_SECTION_PAGES = 30;
export const NOTHING_USABLE = "The AI returned nothing usable.";

function sections(pageCount: number, size: number): Chapter[] {
  const out: Chapter[] = [];
  for (let first = 1; first <= pageCount; first += size) {
    const last = Math.min(first + size - 1, pageCount);
    out.push({ title: `Pages ${first}–${last}`, firstPage: first, lastPage: last });
  }
  return out;
}

/**
 * Turns the model's chapter list into page ranges the worker can trust: inside the document,
 * in order, not overlapping, at most 60 pages each. With nothing usable, the document is cut
 * into 30-page sections, so a PDF always has at least one chapter.
 */
export function normalizeOutline(raw: unknown, pageCount: number): Chapter[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { chapters?: unknown }).chapters)
    ? (raw as { chapters: unknown[] }).chapters
    : [];

  const valid = list
    .map((c) => outlineChapterSchema.safeParse(c))
    .flatMap((r) => (r.success ? [r.data] : []))
    .filter((c) => c.first_page <= pageCount && c.last_page >= c.first_page)
    .map((c) => ({ title: c.title, firstPage: c.first_page, lastPage: Math.min(c.last_page, pageCount) }))
    .sort((a, b) => a.firstPage - b.firstPage);

  const trimmed: Chapter[] = [];
  for (const c of valid) {
    const prevEnd = trimmed.at(-1)?.lastPage ?? 0;
    const firstPage = Math.max(c.firstPage, prevEnd + 1);
    if (firstPage <= c.lastPage) trimmed.push({ ...c, firstPage });
  }
  if (trimmed.length === 0) return sections(pageCount, FALLBACK_SECTION_PAGES);

  return trimmed.flatMap((c) => {
    const span = c.lastPage - c.firstPage + 1;
    if (span <= MAX_CHAPTER_PAGES) return [c];
    const parts: Chapter[] = [];
    for (let first = c.firstPage, n = 1; first <= c.lastPage; first += MAX_CHAPTER_PAGES, n += 1) {
      parts.push({ title: `${c.title} (part ${n})`, firstPage: first, lastPage: Math.min(first + MAX_CHAPTER_PAGES - 1, c.lastPage) });
    }
    return parts;
  });
}

type Parsed = { ok: true; value: ChapterResult; dropped: number } | { ok: false; error: typeof NOTHING_USABLE };

/**
 * Checks each generated item on its own: an item that breaks a rule, or cites a page outside
 * the chapter, is dropped and the rest are kept. Fails only when no question and no flashcard
 * is left.
 */
export function parseChapterResult(raw: unknown, range: { firstPage: number; lastPage: number }): Parsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: NOTHING_USABLE };
  const obj = raw as Record<string, unknown>;
  const listOf = (key: string): unknown[] => (Array.isArray(obj[key]) ? (obj[key] as unknown[]) : []);
  const inRange = (p: number) => p >= range.firstPage && p <= range.lastPage;
  let dropped = 0;

  function keep<T extends { source_page: number }>(items: unknown[], parse: (x: unknown) => { success: boolean; data?: T }): T[] {
    const out: T[] = [];
    for (const item of items) {
      const r = parse(item);
      if (r.success && r.data && inRange(r.data.source_page)) out.push(r.data);
      else dropped += 1;
    }
    return out;
  }

  const concepts = keep(listOf("concepts"), (x) => conceptItemSchema.safeParse(x));
  const seen = new Set<string>();
  const questions = keep(listOf("questions"), (x) => questionItemSchema.safeParse(x)).filter((q) => {
    const key = q.stem.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) {
      dropped += 1;
      return false;
    }
    seen.add(key);
    return true;
  });
  const flashcards = keep(listOf("flashcards"), (x) => flashcardItemSchema.safeParse(x));

  if (questions.length === 0 && flashcards.length === 0) return { ok: false, error: NOTHING_USABLE };
  return { ok: true, value: { concepts, questions, flashcards }, dropped };
}
