import "server-only";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { summariseXp, type XpEntry } from "./xp";

/** Every XP entry with student names, for administrators (row-level security returns all rows only to them). */
export async function getXpOverview() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("xp_ledger")
    .select("id, user_id, quest_id, xp_amount, reason, created_at, voided_at, void_reason, void_batch")
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) return null; // before migration 061 the void columns do not exist
  const rows = (data ?? []) as XpEntry[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: people } = ids.length
    ? await supabase.from("profiles").select("id, full_name").in("id", ids)
    : { data: [] as Array<{ id: string; full_name: string | null }> };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name ?? "Student"]));
  return { ...summariseXp(rows), names };
}
