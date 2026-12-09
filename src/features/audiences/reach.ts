import type { AudienceInput } from "./schema";

export type ReachMessage = { tone: "ok" | "warn"; text: string };

/** Wording for "how many students will see this". Null when there is nothing useful to say. */
export function reachMessage(count: number | null, rows: AudienceInput[]): ReachMessage | null {
  if (count === null) return null;
  const studentRows = rows.filter((r) => r.audience_kind !== "staff_only");
  if (studentRows.length === 0) return null;
  if (count > 0) return { tone: "ok", text: `Reaches ${count} verified student${count === 1 ? "" : "s"}.` };
  const needsEnrolment = studentRows.some((r) => r.audience_kind === "offering" || r.audience_kind === "course");
  return {
    tone: "warn",
    text: needsEnrolment
      ? "Reaches no students yet. Course and offering audiences only reach enrolled students; students are enrolled when their level is confirmed."
      : "Reaches no students yet. Check that students at this level have confirmed placements.",
  };
}
