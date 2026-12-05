/**
 * Quest attempts and due dates, as students see them. Pure, so it is unit-tested and
 * shared by the Quests page and Home.
 *
 * Since migration 044 a student may make several attempts at a quest: rejected and
 * cancelled attempts are history, and at most one attempt is pending or approved.
 */

type Attempt = { quest_id: string; status: string; created_at: string };

/** The attempt that decides what a student can do next, per quest (cancelled ones ignored). */
export function latestAttemptByQuest<T extends Attempt>(submissions: readonly T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const s of submissions) {
    if (s.status === "cancelled") continue;
    const current = latest.get(s.quest_id);
    if (!current || s.created_at > current.created_at) latest.set(s.quest_id, s);
  }
  return latest;
}

export type QuestNextStep = "submit" | "resubmit" | "waiting" | "done" | "closed";

/** What the student can do with a quest, given their latest attempt and whether it is still open. */
export function questNextStep(latest: { status: string } | undefined, isOpen: boolean): QuestNextStep {
  if (latest?.status === "approved") return "done";
  if (latest?.status === "pending") return "waiting";
  if (!isOpen) return "closed";
  return latest?.status === "rejected" ? "resubmit" : "submit";
}

export type DueTone = "overdue" | "soon" | "later";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * A short, relative due label ("Due in 3 days", "Due today", "Closed") and how urgent it is.
 * "Soon" means within 48 hours, which is when Home lists it under "needs attention".
 */
export function dueLabel(dueIso: string | null, now: Date = new Date()): { text: string; tone: DueTone } | null {
  if (!dueIso) return null;
  const due = new Date(dueIso).getTime();
  if (Number.isNaN(due)) return null;
  const left = due - now.getTime();
  if (left <= 0) return { text: "Closed", tone: "overdue" };
  if (left < HOUR) return { text: "Due within the hour", tone: "soon" };
  if (left < DAY) {
    const hours = Math.floor(left / HOUR);
    return { text: `Due in ${hours} hour${hours === 1 ? "" : "s"}`, tone: "soon" };
  }
  const days = Math.floor(left / DAY);
  return { text: `Due in ${days} day${days === 1 ? "" : "s"}`, tone: left < 2 * DAY ? "soon" : "later" };
}

/** Open quests first by nearest deadline, then those without one, newest first. */
export function byDeadline<T extends { due_date: string | null; created_at: string }>(a: T, b: T): number {
  if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
  if (a.due_date) return -1;
  if (b.due_date) return 1;
  return b.created_at.localeCompare(a.created_at);
}
