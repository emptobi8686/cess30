/** Administrator XP controls (migration 061): shared checks and the shapes the admin page shows. */

export type XpEntry = {
  id: string;
  user_id: string;
  quest_id: string | null;
  xp_amount: number;
  reason: string;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
  void_batch: string | null;
};

export const RESET_ALL_PHRASE = "RESET ALL XP";

export function parseXpReason(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length < 3 || value.length > 300) return { ok: false, error: "Give a reason of 3 to 300 characters." };
  return { ok: true, value };
}

export function confirmsResetAll(raw: unknown): boolean {
  return typeof raw === "string" && raw.trim().toUpperCase() === RESET_ALL_PHRASE;
}

export type StudentXp = { user_id: string; total: number; entries: XpEntry[] };
export type XpRemoval = { batch: string; reason: string; at: string; entries: number; xp: number; students: number };

/** Counting XP per student (highest first) and removals grouped by batch (newest first). */
export function summariseXp(rows: XpEntry[]): { students: StudentXp[]; removals: XpRemoval[] } {
  const byStudent = new Map<string, StudentXp>();
  const byBatch = new Map<string, XpRemoval & { people: Set<string> }>();
  for (const row of rows) {
    if (!row.voided_at) {
      const s = byStudent.get(row.user_id) ?? { user_id: row.user_id, total: 0, entries: [] };
      s.total += row.xp_amount;
      s.entries.push(row);
      byStudent.set(row.user_id, s);
    } else if (row.void_batch) {
      const r = byBatch.get(row.void_batch) ?? {
        batch: row.void_batch, reason: row.void_reason ?? "", at: row.voided_at, entries: 0, xp: 0, students: 0, people: new Set<string>(),
      };
      r.entries += 1;
      r.xp += row.xp_amount;
      r.people.add(row.user_id);
      r.students = r.people.size;
      byBatch.set(row.void_batch, r);
    }
  }
  const students = [...byStudent.values()].sort((a, b) => b.total - a.total);
  const removals = [...byBatch.values()]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map((r) => ({ batch: r.batch, reason: r.reason, at: r.at, entries: r.entries, xp: r.xp, students: r.students }));
  return { students, removals };
}
