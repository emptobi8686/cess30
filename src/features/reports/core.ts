/** Student problem reports: pure helpers (unit-tested). The database routes and authorises them. */

export const REPORT_KINDS = ["timetable", "academic", "app"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  timetable: "Timetable error (wrong time, venue or lecturer)",
  academic: "Academic correction (course, level or calendar)",
  app: "Something in BLUEPRINT is not working",
};

export const REPORT_KIND_SHORT: Record<ReportKind, string> = {
  timetable: "Timetable",
  academic: "Academic",
  app: "App problem",
};

/** Database messages that are safe to show as they are. */
export const REPORT_RPC_MESSAGES = [
  "Your account cannot send reports.",
  "Choose what the problem is about.",
  "Describe the problem in at least 10 characters.",
  "Keep the description under 2000 characters.",
  "You have sent 5 reports today. Try again tomorrow.",
  "That lecture no longer exists.",
  "Choose how to close the report.",
  "Report not found.",
  "You cannot handle this report.",
  "You cannot close your own report.",
  "This report is already closed.",
  "Add a note of at least 8 characters to dismiss a report.",
] as const;

export function reportRpcMessage(error: { message?: string } | null, fallback: string): string {
  return error?.message && (REPORT_RPC_MESSAGES as readonly string[]).includes(error.message) ? error.message : fallback;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportInput = { kind: ReportKind; details: string; lectureId: string | null; pagePath: string | null };

export function parseReportForm(form: { get(name: string): unknown }): { ok: true; value: ReportInput } | { ok: false; error: string } {
  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const kind = text("kind");
  if (!(REPORT_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Choose what the problem is about." };
  const details = text("details");
  if (details.length < 10) return { ok: false, error: "Describe the problem in at least 10 characters." };
  if (details.length > 2000) return { ok: false, error: "Keep the description under 2000 characters." };
  const lecture = text("lectureId");
  const path = text("pagePath");
  return {
    ok: true,
    value: {
      kind: kind as ReportKind,
      details,
      lectureId: kind !== "app" && UUID.test(lecture) ? lecture : null,
      pagePath: path.startsWith("/") && !path.startsWith("//") ? path.slice(0, 200) : null,
    },
  };
}

/** Course representatives never see who reported; administrators do. */
export function reporterLabel(report: { level_code: string | null }, name: string | null, viewerIsAdmin: boolean): string {
  if (viewerIsAdmin && name) return name;
  return report.level_code ? `A level ${report.level_code} student` : "A student";
}
