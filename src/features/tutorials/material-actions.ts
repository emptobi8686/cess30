"use server";

/**
 * Tutor Studio: uploaded videos and PDFs.
 *
 * The flow, and why it is split in three:
 *   1. createMaterialAction   saves the details as a draft (no file yet).
 *   2. startUploadAction      says where the file goes. With R2 set up, every file goes there:
 *                             the server signs one PUT, valid for 15 minutes, so the secret key
 *                             never reaches the browser (and downloads from R2 are free). Without
 *                             R2, PDFs go to Supabase Storage with the tutor's own session (the
 *                             storage policy checks they manage this tutorial).
 *   3. finishUploadAction     reads the stored bytes back on the server, checks they really are a
 *                             PDF or MP4 within the size limit, and only then records the file.
 * Files go straight from the browser to storage, never through our server, so large videos do
 * not hit Vercel's request size or time limits.
 */
import { revalidatePath } from "next/cache";
import { parseAudienceField } from "@/features/audiences/schema";
import { materialSchema } from "@/features/tutorials/schema";
import {
  checkMaterialFile, isMaterialPath, looksLikeMp4, looksLikePdf, MATERIAL_BUCKET, PDF_MAX_BYTES, planMaterialPath, VIDEO_MAX_BYTES,
  type UploadKind,
} from "@/features/tutorials/material-file";
import { errorState, successState, type ActionState } from "@/lib/action-state";
import { accessErrorMessage, requireTutorialAuthor } from "@/lib/auth/guards";
import { logServerError } from "@/lib/errors";
import { r2Config, r2Delete, r2Head, r2ReadHead, r2SignedUrl } from "@/lib/storage/r2";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

function revalidate(id: string) {
  revalidatePath("/admin/tutorials");
  revalidatePath(`/admin/tutorials/${id}`);
  revalidatePath("/tutorials");
  revalidatePath(`/tutorials/${id}`);
}

function readDetails(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return v === null ? undefined : String(v);
  };
  return {
    content_type: get("content_type") ?? "",
    title: get("title") ?? "",
    description: get("description"),
    topic: get("topic") ?? "",
    learning_objectives: get("learning_objectives"),
    material_kind: get("material_kind"),
    allow_download: get("allow_download"),
    course_id: get("course_id"),
    level_code: get("level_code"),
  };
}

async function saveAudiences(id: string, raw: FormDataEntryValue | null) {
  const parsed = parseAudienceField(String(raw ?? ""));
  if (!parsed.ok) return parsed;
  const { saveAudiences: save } = await import("@/features/audiences/server");
  const saved = await save("tutorial_audiences", id, parsed.audiences);
  return saved.ok ? { ok: true as const } : { ok: false as const, error: saved.error };
}

/** Step 1: the details, saved as a draft. Returns the new id so the browser can upload the file. */
export async function createMaterialAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireTutorialAuthor();
    const parsed = materialSchema.safeParse(readDetails(formData));
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
    const d = parsed.data;
    if (d.content_type === "video_file" && !r2Config()) return { ok: false, error: "Video uploads are not set up yet. Upload a PDF or paste a video link." };
    const supabase = await createServerSupabaseClient();
    // The id is made here rather than read back: returning the new row would apply the select
    // policy, whose check cannot yet see the row inside the inserting statement (tutors only).
    const id = crypto.randomUUID();
    const { error } = await supabase.from("tutorials").insert({
      id,
      title: d.title,
      description: d.description,
      topic: d.topic,
      learning_objectives: d.learning_objectives,
      course_id: d.course_id,
      level_code: d.level_code,
      content_type: d.content_type,
      material_kind: d.material_kind,
      allow_download: d.content_type === "pdf" ? d.allow_download : false,
      source_type: "tutor_upload",
      is_ai_generated: false,
      embed_allowed: false,
      status: "draft",
      created_by: user.userId,
    });
    if (error) {
      logServerError("tutorials.material.create", error);
      return { ok: false, error: "The material could not be created." };
    }
    const audiences = await saveAudiences(id, formData.get("audiences"));
    if (!audiences.ok) {
      await supabase.from("tutorials").delete().eq("id", id);
      return { ok: false, error: audiences.error };
    }
    revalidate(id);
    return { ok: true, data: { id } };
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "The material could not be created.") };
  }
}

/** Edit the details of an uploaded material (the type and the file are changed separately). */
export async function updateMaterialAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await requireTutorialAuthor();
    const id = String(formData.get("tutorialId") ?? "");
    if (!UUID.test(id)) return errorState("Material not found.");
    const parsed = materialSchema.safeParse(readDetails(formData));
    if (!parsed.success) return errorState(parsed.error.issues[0]?.message ?? "Check the details.");
    const d = parsed.data;
    const audiences = await saveAudiences(id, formData.get("audiences"));
    if (!audiences.ok) return errorState(audiences.error);
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.from("tutorials").update({
      title: d.title,
      description: d.description,
      topic: d.topic,
      learning_objectives: d.learning_objectives,
      course_id: d.course_id,
      level_code: d.level_code,
      ...(d.content_type === "pdf" ? { material_kind: d.material_kind, allow_download: d.allow_download } : {}),
    }).eq("id", id).eq("content_type", d.content_type).select("id").maybeSingle();
    if (error || !data) {
      if (error) logServerError("tutorials.material.update", error);
      return errorState("The material could not be saved.");
    }
    revalidate(id);
    return successState("Saved.");
  } catch (error) {
    return errorState(accessErrorMessage(error, "The material could not be saved."));
  }
}

type Provider = "supabase" | "r2";
type Managed = { id: string; content_type: string; status: string; storage_provider: Provider | null; storage_path: string | null; upload_status: string };

/** The tutorial, if the signed-in person manages it and it can take a new file. */
async function managedForUpload(id: string, kind: UploadKind): Promise<{ ok: true; row: Managed } | { ok: false; error: string }> {
  if (!UUID.test(id)) return { ok: false, error: "Material not found." };
  const supabase = await createServerSupabaseClient();
  const [{ data: row }, { data: canManage }] = await Promise.all([
    supabase.from("tutorials").select("id, content_type, status, storage_provider, storage_path, upload_status").eq("id", id).maybeSingle(),
    supabase.rpc("can_manage_tutorial", { p_id: id }),
  ]);
  if (!row || canManage !== true) return { ok: false, error: "Material not found." };
  if (row.content_type !== kind) return { ok: false, error: "This material takes a different type of file." };
  if (row.status === "published") return { ok: false, error: "Withdraw this material before replacing its file." };
  if (row.status === "removed") return { ok: false, error: "This material was taken down." };
  return { ok: true, row: row as Managed };
}

/** Step 2: where to upload. */
export async function startUploadAction(
  id: string,
  kind: UploadKind,
  file: { type: string; size: number; name: string }
): Promise<ActionResult<{ path: string; provider: Provider; uploadUrl: string | null }>> {
  try {
    await requireTutorialAuthor();
    const check = checkMaterialFile(kind, file);
    if (!check.ok) return check;
    const managed = await managedForUpload(id, kind);
    if (!managed.ok) return managed;
    const path = planMaterialPath(id, kind);
    const config = r2Config();
    if (!config) {
      if (kind === "pdf") return { ok: true, data: { path, provider: "supabase", uploadUrl: null } };
      return { ok: false, error: "Video uploads are not set up yet." };
    }
    // content-type is part of the signature, so the browser must upload exactly that type.
    const contentType = kind === "pdf" ? "application/pdf" : "video/mp4";
    const uploadUrl = r2SignedUrl(config, { method: "PUT", key: path, expiresIn: UPLOAD_URL_TTL_SECONDS, contentType });
    return { ok: true, data: { path, provider: "r2", uploadUrl } };
  } catch (error) {
    return { ok: false, error: accessErrorMessage(error, "The upload could not start.") };
  }
}

type Inspected = { ok: true; size: number } | { ok: false; error: string };

async function inspectSupabasePdf(path: string): Promise<Inspected> {
  const admin = createAdminSupabaseClient();
  const { data } = await admin.storage.from(MATERIAL_BUCKET).createSignedUrl(path, 60);
  if (!data?.signedUrl) return { ok: false, error: "The upload did not arrive. Try again." };
  const res = await fetch(data.signedUrl, { headers: { range: "bytes=0-15" }, cache: "no-store" });
  if (!res.ok) return { ok: false, error: "The upload did not arrive. Try again." };
  const head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
  // "bytes 0-15/123456": the total after the slash is the stored size.
  const total = Number(res.headers.get("content-range")?.split("/")[1] ?? res.headers.get("content-length") ?? 0);
  if (!looksLikePdf(head)) return { ok: false, error: "That file is not a PDF." };
  if (!Number.isFinite(total) || total <= 0 || total > PDF_MAX_BYTES) return { ok: false, error: "PDFs can be up to 50 MB." };
  return { ok: true, size: total };
}

async function inspectR2(kind: UploadKind, path: string): Promise<Inspected> {
  const config = r2Config();
  if (!config) return { ok: false, error: "File storage is not set up yet." };
  const head = await r2Head(config, path);
  if (!head) return { ok: false, error: "The upload did not arrive. Try again." };
  const max = kind === "pdf" ? PDF_MAX_BYTES : VIDEO_MAX_BYTES;
  if (head.size <= 0 || head.size > max) return { ok: false, error: kind === "pdf" ? "PDFs can be up to 50 MB." : "Videos can be up to 1 GB." };
  const bytes = await r2ReadHead(config, path, 16);
  if (kind === "pdf" ? !looksLikePdf(bytes) : !looksLikeMp4(bytes)) {
    return { ok: false, error: kind === "pdf" ? "That file is not a PDF." : "That file is not an MP4 video." };
  }
  return { ok: true, size: head.size };
}

async function deleteObject(provider: Provider, path: string) {
  try {
    if (provider === "supabase") {
      await createAdminSupabaseClient().storage.from(MATERIAL_BUCKET).remove([path]);
    } else {
      const config = r2Config();
      if (config) await r2Delete(config, path);
    }
  } catch (error) {
    logServerError("tutorials.material.deleteObject", error);
  }
}

/**
 * Step 3: check the stored file and record it. pageCount and durationSeconds come from the
 * tutor's own preview; they are only displayed, so they are range-checked, not trusted for access.
 */
export async function finishUploadAction(
  id: string,
  kind: UploadKind,
  path: string,
  provider: Provider,
  facts: { pageCount?: number | null; durationSeconds?: number | null }
): Promise<ActionResult> {
  try {
    await requireTutorialAuthor();
    const managed = await managedForUpload(id, kind);
    if (!managed.ok) return managed;
    if (!isMaterialPath(id, kind, path)) return { ok: false, error: "Upload not recognised. Try again." };
    // Videos only ever go to R2; a PDF goes to Supabase only while R2 is not set up.
    if (provider !== "r2" && provider !== "supabase") return { ok: false, error: "Upload not recognised. Try again." };
    if (kind === "video_file" && provider !== "r2") return { ok: false, error: "Upload not recognised. Try again." };

    const inspected = provider === "r2" ? await inspectR2(kind, path) : await inspectSupabasePdf(path);
    const admin = createAdminSupabaseClient();
    if (!inspected.ok) {
      await deleteObject(provider, path);
      // Keep a working file if this was a replacement; otherwise show the failure so the tutor can retry.
      if (!managed.row.storage_path) {
        await admin.from("tutorials").update({ upload_status: "failed", upload_error: inspected.error }).eq("id", id);
      }
      revalidate(id);
      return { ok: false, error: inspected.error };
    }

    const pageCount = kind === "pdf" && Number.isInteger(facts.pageCount) && facts.pageCount! >= 1 && facts.pageCount! <= 5000 ? facts.pageCount! : null;
    const duration = kind === "video_file" && Number.isFinite(facts.durationSeconds) && facts.durationSeconds! > 0 && facts.durationSeconds! < 24 * 3600
      ? Math.round(facts.durationSeconds!) : null;
    const { error } = await admin.from("tutorials").update({
      storage_provider: provider,
      storage_path: path,
      file_mime: kind === "pdf" ? "application/pdf" : "video/mp4",
      file_size_bytes: inspected.size,
      page_count: pageCount,
      duration_seconds: duration,
      upload_status: "uploaded",
      upload_error: null,
    }).eq("id", id).neq("status", "published");
    if (error) {
      logServerError("tutorials.material.finish", error);
      await deleteObject(provider, path);
      return { ok: false, error: "The file could not be saved. Try again." };
    }
    if (managed.row.storage_path && managed.row.storage_path !== path) {
      await deleteObject(managed.row.storage_provider ?? (kind === "pdf" ? "supabase" : "r2"), managed.row.storage_path);
    }
    revalidate(id);
    return { ok: true, data: undefined };
  } catch (error) {
    logServerError("tutorials.material.finish", error);
    return { ok: false, error: accessErrorMessage(error, "The file could not be checked. Try again.") };
  }
}
