/** Pure helpers for the tutorial workspace (staff and tutors). The database decides every write. */

export type Engagement = { saves: number; completions: number };

/** Whether to offer "Publish without review": the author, trusted for the tutorial's level, not AI, not yet published. */
export function canOfferSelfPublish(
  tutorial: { created_by: string; level_code: string | null; status: string; is_ai_generated: boolean },
  userId: string,
  trustedLevels: string[]
): boolean {
  return (
    tutorial.created_by === userId &&
    !tutorial.is_ai_generated &&
    (tutorial.status === "draft" || tutorial.status === "in_review") &&
    tutorial.level_code !== null &&
    trustedLevels.includes(tutorial.level_code)
  );
}

/** "3 saves · 1 completed": counts only, never who. */
export function engagementLabel(engagement: Engagement | undefined): string | null {
  if (!engagement) return null;
  const saves = `${engagement.saves} ${engagement.saves === 1 ? "save" : "saves"}`;
  return `${saves} · ${engagement.completions} completed`;
}

export function engagementMap(rows: Array<{ tutorial_id: string; saves: number; completions: number }> | null): Map<string, Engagement> {
  return new Map((rows ?? []).map((row) => [row.tutorial_id, { saves: row.saves, completions: row.completions }]));
}
