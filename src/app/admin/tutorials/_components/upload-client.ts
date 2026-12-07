"use client";

/**
 * Browser side of Tutor Studio uploads. The file goes straight from the tutor's device to
 * storage (Cloudflare R2 when set up; Supabase for PDFs until then), with progress, and the server then
 * checks it. XMLHttpRequest is used instead of fetch because only it reports upload progress.
 */
import { finishUploadAction, startUploadAction } from "@/features/tutorials/material-actions";
import { MATERIAL_BUCKET, type UploadKind } from "@/features/tutorials/material-file";
import { createClient } from "@/lib/supabase/client";
import type { ActionResult } from "@/types";

export type FileFacts = { pageCount: number | null; durationSeconds: number | null };

function put(method: "POST" | "PUT", url: string, file: Blob, headers: Record<string, string>, onProgress: (fraction: number) => void): Promise<number> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => resolve(0);
    xhr.onabort = () => resolve(0);
    xhr.send(file);
  });
}

async function uploadToSupabase(path: string, file: File, onProgress: (f: number) => void): Promise<boolean> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !base || !anon) return false;
  // The storage policy checks, as this signed-in tutor, that they manage the tutorial.
  const status = await put("POST", `${base}/storage/v1/object/${MATERIAL_BUCKET}/${path}`, file, {
    authorization: `Bearer ${token}`,
    apikey: anon,
    "content-type": "application/pdf",
    "x-upsert": "false",
  }, onProgress);
  return status >= 200 && status < 300;
}

/** Upload one file for a tutorial and have the server check and record it. */
export async function uploadMaterialFile(
  id: string,
  kind: UploadKind,
  file: File,
  facts: FileFacts,
  onProgress: (fraction: number) => void
): Promise<ActionResult> {
  const started = await startUploadAction(id, kind, { type: file.type, size: file.size, name: file.name });
  if (!started.ok) return started;
  onProgress(0);
  const { path, provider, uploadUrl } = started.data;
  const sent = provider === "r2" && uploadUrl
    ? await put("PUT", uploadUrl, file, { "content-type": kind === "pdf" ? "application/pdf" : "video/mp4" }, onProgress).then((s) => s >= 200 && s < 300)
    : provider === "supabase" && kind === "pdf"
      ? await uploadToSupabase(path, file, onProgress)
      : false;
  if (!sent) return { ok: false, error: "The upload was interrupted. Check your connection and try again." };
  onProgress(1);
  return finishUploadAction(id, kind, path, provider, facts);
}

/** Page count and a first-page image of a local PDF, for the tutor's preview. */
export async function previewPdf(file: File, canvas: HTMLCanvasElement | null): Promise<number | null> {
  try {
    const pdfjs = await import("pdfjs-dist");
    const worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    pdfjs.GlobalWorkerOptions.workerPort = worker;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
    try {
      const doc = await task.promise;
      if (canvas) {
        const page = await doc.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 240 / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvas, viewport }).promise;
      }
      return doc.numPages;
    } finally {
      void task.destroy();
      worker.terminate();
    }
  } catch {
    return null;
  }
}
