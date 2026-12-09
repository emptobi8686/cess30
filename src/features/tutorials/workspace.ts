/** Pure helpers for the tutorial workspace (staff and tutors). The database decides every write. */

export type Engagement = { saves: number; completions: number };

/** Whether to offer "Publish without review": the author, trusted for the tutorial's level, not AI, not yet published. */
export function canOfferSelfPublish(
  tutorial: { created_by: string; level_code: string | null; status: string; is_ai_generated: boolean },
  userId: string,
  trustedLevels: string[],
  /** Administrators publish their own tutorials directly, at any level (migration 059). */
  isAdmin = false
): boolean {
  return (
    tutorial.created_by === userId &&
    !tutorial.is_ai_generated &&
    (tutorial.status === "draft" || tutorial.status === "in_review") &&
    (isAdmin || (tutorial.level_code !== null && trustedLevels.includes(tutorial.level_code)))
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

export const WORKSPACE_TABS = [
  { key: "mine", label: "My materials", need: "author" },
  { key: "draft", label: "Drafts", need: "author" },
  { key: "in_review", label: "Pending review", need: "author" },
  { key: "published", label: "Published", need: "author" },
  { key: "failed", label: "Upload problems", need: "author" },
  { key: "review", label: "Review queue", need: "reviewer" },
  { key: "reported", label: "Reported", need: "staff" },
  { key: "links", label: "Link problems", need: "author" },
] as const;

export type WorkspaceTabKey = (typeof WORKSPACE_TABS)[number]["key"];

/** Tabs for this person: authors see their queues, reviewers the review queue, staff the reports. */
export function workspaceTabs(access: { isStaff: boolean; canAuthorTutorials: boolean; canReviewTutorials: boolean }) {
  return WORKSPACE_TABS.filter((tab) =>
    tab.need === "staff" ? access.isStaff : tab.need === "author" ? access.canAuthorTutorials : access.canReviewTutorials
  );
}
