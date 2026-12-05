/**
 * Home: "needs attention" and "what changed since your last visit". Pure, so it is
 * unit-tested; the page and src/features/home/queries.ts supply the rows.
 */
import { dueLabel, questNextStep, type DueTone } from "@/features/quests/attempts";

// ── Last visit ──────────────────────────────────────────────────────────────
// A cookie keeps the start of the previous and the current visit ("v1:<prev>:<cur>",
// milliseconds). A visit ends after 30 minutes away, so refreshing Home keeps showing
// the same changes instead of clearing them.

export const LAST_VISIT_COOKIE = "bp-home-visit";
const SESSION_GAP_MS = 30 * 60_000;
const MAX_LOOKBACK_MS = 14 * 24 * 3_600_000;

function parseVisits(value: string | undefined): { prev: number | null; cur: number } | null {
  const match = /^v1:(\d*):(\d+)$/.exec(value ?? "");
  if (!match) return null;
  return { prev: match[1] ? Number(match[1]) : null, cur: Number(match[2]) };
}

/**
 * The moment "what changed" counts from (null on a first visit), and the cookie value
 * to store for this visit.
 */
export function visitWindow(cookie: string | undefined, now: Date = new Date()): { since: string | null; next: string } {
  const t = now.getTime();
  const visits = parseVisits(cookie);
  if (!visits || visits.cur > t) return { since: null, next: `v1::${t}` };

  const newVisit = t - visits.cur > SESSION_GAP_MS;
  const from = newVisit ? visits.cur : visits.prev;
  const since = from === null ? null : new Date(Math.max(from, t - MAX_LOOKBACK_MS)).toISOString();
  return { since, next: newVisit ? `v1:${visits.cur}:${t}` : `v1:${visits.prev ?? ""}:${visits.cur}` };
}

// ── Needs attention ─────────────────────────────────────────────────────────

export type AttentionItem = { key: string; title: string; detail: string; href: string; tone: DueTone };

const WEEK_MS = 7 * 24 * 3_600_000;

export function needsAttention(input: {
  quests: ReadonlyArray<{ id: string; title: string; due_date: string | null }>;
  latestByQuest: ReadonlyMap<string, { status: string }>;
  overdueStudySessions: number;
  now?: Date;
}): AttentionItem[] {
  const now = input.now ?? new Date();
  const items: Array<AttentionItem & { order: number }> = [];

  for (const quest of input.quests) {
    const due = dueLabel(quest.due_date, now);
    if (due?.tone === "overdue") continue;
    const step = questNextStep(input.latestByQuest.get(quest.id), true);
    const dueSoon = quest.due_date !== null && new Date(quest.due_date).getTime() - now.getTime() <= WEEK_MS;
    if (step === "resubmit") {
      items.push({
        key: `quest-${quest.id}`,
        title: `Resubmit: ${quest.title}`,
        detail: due ? `Not approved yet. ${due.text}.` : "Not approved yet. You can send new evidence.",
        href: "/quests",
        tone: due?.tone === "soon" ? "soon" : "later",
        order: quest.due_date ? new Date(quest.due_date).getTime() : Number.MAX_SAFE_INTEGER,
      });
    } else if (step === "submit" && dueSoon && due) {
      items.push({
        key: `quest-${quest.id}`,
        title: quest.title,
        detail: `Quest. ${due.text}.`,
        href: "/quests",
        tone: due.tone,
        order: new Date(quest.due_date as string).getTime(),
      });
    }
  }

  items.sort((a, b) => a.order - b.order);

  if (input.overdueStudySessions > 0) {
    const n = input.overdueStudySessions;
    items.push({
      key: "study-overdue",
      title: `${n} study session${n === 1 ? "" : "s"} overdue`,
      detail: "Mark them done or move them to another day.",
      href: "/study-planner",
      tone: "later",
      order: Number.MAX_SAFE_INTEGER,
    });
  }

  return items.slice(0, 5).map(({ key, title, detail, href, tone }) => ({ key, title, detail, href, tone }));
}

// ── What changed ────────────────────────────────────────────────────────────

export type ChangeItem = { key: string; label: string; title: string; href: string; at: string };

export function whatChanged(input: {
  since: string;
  announcements: ReadonlyArray<{ id: string; title: string; published_at: string }>;
  quests: ReadonlyArray<{ id: string; title: string; created_at: string }>;
  lectures: ReadonlyArray<{
    id: string;
    lecture_date: string;
    is_cancelled: boolean;
    created_at: string;
    updated_at: string;
    courses: { course_code: string } | null;
  }>;
  tutorials: ReadonlyArray<{ id: string; title: string; published_at: string }>;
  limit?: number;
}): ChangeItem[] {
  const items: ChangeItem[] = [];
  for (const a of input.announcements) {
    items.push({ key: `a-${a.id}`, label: "Announcement", title: a.title, href: "/announcements", at: a.published_at });
  }
  for (const q of input.quests) {
    items.push({ key: `q-${q.id}`, label: "New quest", title: q.title, href: "/quests", at: q.created_at });
  }
  for (const l of input.lectures) {
    const code = l.courses?.course_code ?? "Lecture";
    const label = l.is_cancelled ? "Lecture cancelled" : l.created_at > input.since ? "New lecture" : "Lecture changed";
    items.push({
      key: `l-${l.id}`,
      label,
      title: `${code} on ${l.lecture_date}`,
      href: `/timetable?view=agenda`,
      at: l.updated_at,
    });
  }
  for (const t of input.tutorials) {
    items.push({ key: `t-${t.id}`, label: "New tutorial", title: t.title, href: `/tutorials/${t.id}`, at: t.published_at });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, input.limit ?? 6);
}
