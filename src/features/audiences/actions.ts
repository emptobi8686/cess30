"use server";

import { logServerError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { audienceListSchema } from "./schema";

/**
 * How many verified students an audience list reaches. Read-only. The audience_reach RPC only
 * answers staff and admins; anyone else (or any error) gets null and the picker shows nothing.
 */
export async function audienceReachAction(rows: unknown): Promise<number | null> {
  const parsed = audienceListSchema.safeParse(rows);
  if (!parsed.success) return null;
  if (parsed.data.length === 0) return 0;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("audience_reach", { p_rows: parsed.data });
  if (error) {
    logServerError("audiences.reach", error);
    return null;
  }
  return typeof data === "number" ? data : null;
}
