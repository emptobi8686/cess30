import { describeAudience, type AudienceInput } from "./schema";

function keyOf(a: AudienceInput): string {
  switch (a.audience_kind) {
    case "level": return `level:${a.level_code}`;
    case "course": return `course:${a.course_id}`;
    case "offering": return `offering:${a.offering_id}`;
    default: return a.audience_kind;
  }
}

export function hasAudience(rows: AudienceInput[], row: AudienceInput): boolean {
  const key = keyOf(row);
  return rows.some((r) => keyOf(r) === key);
}

/** Adds the audience when missing, removes it when already chosen. */
export function toggleAudience(rows: AudienceInput[], row: AudienceInput): AudienceInput[] {
  const key = keyOf(row);
  return hasAudience(rows, row) ? rows.filter((r) => keyOf(r) !== key) : [...rows, row];
}

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** One plain sentence saying who can open the item, or null when nobody can. */
export function audienceSummary(rows: AudienceInput[], labels: Record<string, string>): string | null {
  if (rows.length === 0) return null;
  const staff = rows.some((r) => r.audience_kind === "staff_only");
  if (rows.some((r) => r.audience_kind === "department")) return "Every student in the department.";
  const groups = rows.filter((r) => r.audience_kind !== "staff_only").map((r) => describeAudience(r, labels));
  if (groups.length === 0) return staff ? "Staff only. No student can see it." : null;
  return `Students in ${joinAnd(groups)}${staff ? ", and staff" : ""}.`;
}
