import "server-only";

import { requireStaff } from "@/lib/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { reporterLabel, type ReportKind } from "./core";

export type ProblemReport = {
  id: string;
  kind: ReportKind;
  level_code: string | null;
  details: string;
  page_path: string | null;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
  resolved_at: string | null;
  resolution_note: string | null;
  lecture: { course: string | null; date: string; start: string; venue: string } | null;
};

const SELECT = `id, kind, level_code, details, page_path, status, created_at, resolved_at, resolution_note, reporter_id,
  lecture_sessions ( lecture_date, start_time, venue, courses ( course_code ) )`;

type Row = Omit<ProblemReport, "lecture"> & {
  reporter_id: string;
  lecture_sessions: { lecture_date: string; start_time: string; venue: string; courses: { course_code: string } | null } | null;
};

function toReport(row: Row): ProblemReport {
  const l = row.lecture_sessions;
  return {
    id: row.id, kind: row.kind, level_code: row.level_code, details: row.details, page_path: row.page_path, status: row.status,
    created_at: row.created_at, resolved_at: row.resolved_at, resolution_note: row.resolution_note,
    lecture: l ? { course: l.courses?.course_code ?? null, date: l.lecture_date, start: l.start_time, venue: l.venue } : null,
  };
}

/** The signed-in student's own reports (RLS: reporter only), newest first. */
export async function getMyReports(userId: string): Promise<ProblemReport[]> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.from("problem_reports").select(SELECT).eq("reporter_id", userId).order("created_at", { ascending: false }).limit(20);
  return ((data ?? []) as unknown as Row[]).map(toReport);
}

/**
 * Reports this staff member handles (RLS: admins all; course reps their level's timetable and
 * academic reports). Reporter names are loaded for administrators only.
 */
export async function getReportsQueue(status: "open" | "closed"): Promise<Array<ProblemReport & { reporter: string }>> {
  const access = await requireStaff();
  const supabase = await createServerSupabaseClient();
  let query = supabase.from("problem_reports").select(SELECT).order("created_at", { ascending: status === "open" }).limit(100);
  query = status === "open" ? query.eq("status", "open") : query.neq("status", "open");
  const { data, error } = await query;
  if (error) throw new Error("Could not load reports.");
  const rows = (data ?? []) as unknown as Row[];
  let names = new Map<string, string>();
  if (access.isAdmin && rows.length > 0) {
    const { createAdminSupabaseClient } = await import("@/lib/supabase/admin");
    const { data: people } = await createAdminSupabaseClient()
      .from("profiles").select("id, full_name").in("id", Array.from(new Set(rows.map((r) => r.reporter_id))));
    names = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
  }
  return rows.map((row) => ({ ...toReport(row), reporter: reporterLabel(row, names.get(row.reporter_id) ?? null, access.isAdmin) }));
}
