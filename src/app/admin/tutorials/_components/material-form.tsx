"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AudiencePicker } from "@/components/shared/audience-picker";
import { FormStatus } from "@/components/shared/form-status";
import { useStaffAccess, useTutorialLevels } from "@/components/shared/staff-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toAudienceInputs } from "@/features/audiences/schema";
import { createMaterialAction, updateMaterialAction } from "@/features/tutorials/material-actions";
import { checkMaterialFile, contentTypeFor, IMAGE_MAX_COUNT, type UploadKind } from "@/features/tutorials/material-file";
import { formatBytes, MATERIAL_KIND_LABELS, type MaterialKind } from "@/features/tutorials/materials";
import type { TutorialRow } from "@/features/tutorials/queries";
import { IDLE_ACTION_STATE } from "@/lib/action-state";
import { previewPdf, uploadImages, uploadMaterialFile, type FileFacts } from "./upload-client";

const SELECT = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm";

type Picked = { file: File; facts: FileFacts } | null;

/** File input with a local preview: first page and page count for PDFs, the video itself for MP4s. */
export function FilePicker({ kind, onPick, disabled }: { kind: "pdf" | "video_file"; onPick: (picked: Picked) => void; disabled?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picked, setPicked] = useState<Picked>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const choose = async (file: File | undefined) => {
    setError(null);
    setPicked(null);
    onPick(null);
    if (videoUrl) { URL.revokeObjectURL(videoUrl); setVideoUrl(null); }
    if (!file) return;
    const check = checkMaterialFile(kind, file);
    if (!check.ok) { setError(check.error); return; }
    if (kind === "pdf") {
      setChecking(true);
      const pageCount = await previewPdf(file, canvas.current);
      setChecking(false);
      if (pageCount === null) { setError("This PDF could not be read. It may be damaged or password-protected."); return; }
      const next = { file, facts: { pageCount, durationSeconds: null } };
      setPicked(next);
      onPick(next);
    } else {
      setVideoUrl(URL.createObjectURL(file));
      const next = { file, facts: { pageCount: null, durationSeconds: null } };
      setPicked(next);
      onPick(next);
    }
  };

  return (
    <div className="space-y-2">
      <Input type="file" accept={kind === "pdf" ? "application/pdf,.pdf" : "video/mp4,.mp4"} disabled={disabled}
        aria-label={kind === "pdf" ? "PDF file" : "MP4 video file"} onChange={(e) => void choose(e.target.files?.[0])} />
      <p className="text-xs text-muted-foreground">
        {kind === "pdf" ? "PDF, up to 50 MB." : "MP4, up to 1 GB. Students download this exact file, so keep it small: 720p is usually enough."}
      </p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {checking ? <p className="text-sm text-muted-foreground">Reading the PDF…</p> : null}
      <canvas ref={canvas} className={kind === "pdf" && picked ? "rounded border bg-white" : "hidden"} aria-label="First page preview" role="img" />
      {kind === "pdf" && picked ? (
        <p className="text-xs text-muted-foreground">{picked.facts.pageCount} pages · {formatBytes(picked.file.size)}</p>
      ) : null}
      {videoUrl ? (
        <video src={videoUrl} controls playsInline preload="metadata" className="aspect-video w-full max-w-md rounded border bg-black"
          onLoadedMetadata={(e) => {
            const duration = e.currentTarget.duration;
            if (picked && Number.isFinite(duration)) {
              const next = { file: picked.file, facts: { pageCount: null, durationSeconds: duration } };
              setPicked(next);
              onPick(next);
            }
          }}
          onError={() => setError("This video cannot be played in the browser. Export it as MP4 (H.264 video, AAC audio) and try again.")} />
      ) : null}
    </div>
  );
}

/** Sort picked images by name, numbers in order (IMG_2 before IMG_10), which is how phones name photos. */
function byName(a: File, b: File) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Several images at once, with thumbnails in the order they will be uploaded. Files that are not
 * JPG, PNG or WebP, or are over 10 MB, are listed and left out; at most `max` are kept.
 */
export function ImagesPicker({ max, onPick, disabled, label = "Image files" }: {
  max: number; onPick: (files: File[]) => void; disabled?: boolean; label?: string;
}) {
  const [items, setItems] = useState<Array<{ file: File; url: string }>>([]);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => () => { items.forEach((i) => URL.revokeObjectURL(i.url)); }, [items]);

  const choose = (list: FileList | null) => {
    const files = Array.from(list ?? []).sort(byName);
    const issues: string[] = [];
    const ok: File[] = [];
    for (const file of files) {
      const check = checkMaterialFile("image", file);
      if (!check.ok) issues.push(`${file.name}: ${check.error}`);
      else if (ok.length >= max) issues.push(`${file.name}: left out, a set holds up to ${IMAGE_MAX_COUNT} images.`);
      else ok.push(file);
    }
    setProblems(issues);
    setItems(ok.map((file) => ({ file, url: URL.createObjectURL(file) })));
    onPick(ok);
  };

  return (
    <div className="space-y-2">
      <Input type="file" multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={disabled || max <= 0}
        aria-label={label} onChange={(e) => choose(e.target.files)} />
      <p className="text-xs text-muted-foreground">
        JPG, PNG or WebP, up to 10 MB each. {max < IMAGE_MAX_COUNT ? `You can add ${max} more.` : `Up to ${IMAGE_MAX_COUNT} images.`} They
        are sorted by file name; you can change the order after uploading.
      </p>
      {problems.length > 0 ? (
        <ul role="alert" className="list-disc space-y-0.5 pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      ) : null}
      {items.length > 0 ? (
        <>
          <ol className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Images to upload">
            {items.map((item, index) => (
              <li key={item.url} className="relative overflow-hidden rounded border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.url} alt={`Image ${index + 1}: ${item.file.name}`} className="aspect-square w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-background/90 px-1 text-xs font-medium">{index + 1}</span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            {items.length === 1 ? "1 image" : `${items.length} images`} · {formatBytes(items.reduce((n, i) => n + i.file.size, 0))}
          </p>
        </>
      ) : null}
    </div>
  );
}

type Step = "save" | "upload" | "check";
const STEPS: Array<{ id: Step; label: string }> = [
  { id: "save", label: "Save the details" },
  { id: "upload", label: "Upload the file" },
  { id: "check", label: "Check the file" },
];

/** Where an upload is, so a long wait shows movement instead of a frozen button. */
function UploadSteps({ step }: { step: Step }) {
  const at = STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="space-y-1 text-sm" aria-label="Upload steps">
      {STEPS.map((s, i) => (
        <li key={s.id} className={i === at ? "font-medium text-foreground" : i < at ? "text-primary" : "text-muted-foreground"}
          aria-current={i === at ? "step" : undefined}>
          {i < at ? "✓ " : `${i + 1}. `}{s.label}{i === at ? "…" : ""}
        </li>
      ))}
    </ol>
  );
}

function Progress({ value, label }: { value: number; label: string }) {
  const percent = Math.round(value * 100);
  return (
    <div className="space-y-1">
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">{percent < 100 ? `${label}: ${percent}%` : "Checking the file…"}</p>
    </div>
  );
}

/** The material's AI settings, or null when study aids are not set up (the checkboxes are hidden). */
export type AiFormSettings = { enabled: boolean; sourceOnly: boolean } | null;

function AiFields({ ai }: { ai: NonNullable<AiFormSettings> }) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-border/70 p-3 sm:p-4">
      <legend className="px-1 text-sm font-semibold">Practice questions</legend>
      <input type="hidden" name="ai_fields" value="1" />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="ai_enabled" defaultChecked={ai.enabled} className="mt-0.5 h-4 w-4" />
        <span>Make practice questions and flashcards from this PDF <span className="text-muted-foreground">(AI, you can edit them)</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="ai_source_only" defaultChecked={ai.sourceOnly} className="mt-0.5 h-4 w-4" />
        <span>Hide the PDF itself <span className="text-muted-foreground">(students only get the questions)</span></span>
      </label>
      <p className="text-xs text-muted-foreground">The PDF is sent to Google Gemini to write them. Students get them when you publish.</p>
    </fieldset>
  );
}

function DetailsFields({ kind, tutorial, courses, ai = null }: {
  kind: UploadKind; tutorial?: TutorialRow; courses: Array<{ id: string; label: string; level: string }>; ai?: AiFormSettings;
}) {
  const { isAdmin } = useStaffAccess();
  const levels = useTutorialLevels();
  const hasExtras = Boolean(tutorial?.description || tutorial?.learning_objectives.length || tutorial?.allow_download === false);
  return (
    <>
      <input type="hidden" name="content_type" value={contentTypeFor(kind)} />
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">About it</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="mf-title">Title</Label>
            <Input id="mf-title" name="title" required minLength={3} maxLength={160} defaultValue={tutorial?.title ?? ""} placeholder="e.g. Shear force and bending moment" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-topic">Topic</Label>
            <Input id="mf-topic" name="topic" required minLength={2} maxLength={80} defaultValue={tutorial?.topic ?? ""} placeholder="e.g. Beams" />
          </div>
          {kind !== "video_file" ? (
            <div className="space-y-1.5">
              <Label htmlFor="mf-kind">What is it?</Label>
              <select id="mf-kind" name="material_kind" required defaultValue={tutorial?.material_kind ?? "lecture_notes"} className={SELECT}>
                {(Object.keys(MATERIAL_KIND_LABELS) as MaterialKind[]).map((k) => <option key={k} value={k}>{k === "other" ? "Other" : MATERIAL_KIND_LABELS[k]}</option>)}
              </select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="mf-level">Level</Label>
            <select id="mf-level" name="level_code" defaultValue={tutorial?.level_code ?? levels[0] ?? ""} className={SELECT}>
              {isAdmin ? <option value="">Any</option> : null}
              {levels.map((l) => <option key={l} value={l}>Level {l}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-course">Course (optional)</Label>
            <select id="mf-course" name="course_id" defaultValue={tutorial?.course_id ?? ""} className={SELECT}>
              <option value="">None</option>
              {courses.filter((c) => levels.includes(c.level)).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Level and course only sort it on the Tutorials page. Who can open it is set below.</p>
      </fieldset>
      <details className="group rounded-lg border border-border/70 p-3 sm:p-4" open={hasExtras || undefined}>
        <summary className="cursor-pointer text-sm font-semibold marker:text-muted-foreground">More options <span className="font-normal text-muted-foreground">(optional)</span></summary>
        <div className="mt-3 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="mf-description">Short description</Label>
            <Textarea id="mf-description" name="description" maxLength={2000} defaultValue={tutorial?.description ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-objectives">What students will learn (one per line, up to 8)</Label>
            <Textarea id="mf-objectives" name="learning_objectives" defaultValue={tutorial?.learning_objectives.join("\n") ?? ""} />
          </div>
          {kind !== "video_file" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="allow_download" defaultChecked={tutorial?.allow_download ?? true} className="h-4 w-4" />
              {kind === "pdf" ? "Students may download this PDF" : "Students may download these images"}
            </label>
          ) : null}
        </div>
      </details>
      {kind === "pdf" && ai ? <AiFields ai={ai} /> : null}
      <AudiencePicker name="audiences" id="mf-audience" levels={levels} defaultValue={toAudienceInputs(tutorial?.tutorial_audiences)} />
    </>
  );
}

/** New upload: details and file together. Saves a draft first, so a failed upload can be retried. */
export function NewMaterialForm({ kind, courses, ai = null }: { kind: UploadKind; courses: Array<{ id: string; label: string; level: string }>; ai?: AiFormSettings }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked>(null);
  const [images, setImages] = useState<File[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [progressLabel, setProgressLabel] = useState("Uploading");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step | null>(null);

  const submit = async (formData: FormData) => {
    if (kind === "image" ? images.length === 0 : !picked) {
      setError(kind === "pdf" ? "Choose the PDF to upload." : kind === "image" ? "Choose the images to upload." : "Choose the video to upload.");
      return;
    }
    setBusy(true);
    setError(null);
    setStep("save");
    const created = await createMaterialAction(formData);
    if (!created.ok) { setError(created.error); setBusy(false); setStep(null); return; }
    setStep("upload");
    const onProgress = (fraction: number) => { setProgress(fraction); if (fraction >= 1) setStep("check"); };
    const uploaded = kind === "image"
      ? await uploadImages(created.data.id, images, (fraction, index) => {
        onProgress(fraction);
        setProgressLabel(`Uploading image ${index + 1} of ${images.length}`);
      })
      : await uploadMaterialFile(created.data.id, kind, picked!.file, picked!.facts, onProgress);
    // The draft exists either way; on failure its page offers "Try again" (or adding the rest).
    router.push(`/admin/tutorials/${created.data.id}?${uploaded.ok ? "uploaded=1" : "upload=failed"}`);
  };

  return (
    <form action={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label>{kind === "pdf" ? "PDF" : kind === "image" ? "Images" : "Video"}</Label>
        {kind === "image"
          ? <ImagesPicker max={IMAGE_MAX_COUNT} onPick={setImages} disabled={busy} />
          : <FilePicker kind={kind} onPick={setPicked} disabled={busy} />}
      </div>
      <DetailsFields kind={kind} courses={courses} ai={ai} />
      {step ? <UploadSteps step={step} /> : null}
      {progress !== null ? <Progress value={progress} label={progressLabel} /> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload as draft"}</Button>
      <p className="text-xs text-muted-foreground">
        {busy
          ? "Keep this page open until it finishes. Big files take longer on mobile data."
          : "Students cannot see it until you publish it."}
      </p>
    </form>
  );
}

export function EditMaterialForm({ tutorial, courses, ai = null }: { tutorial: TutorialRow; courses: Array<{ id: string; label: string; level: string }>; ai?: AiFormSettings }) {
  const [state, action, pending] = useActionState(updateMaterialAction, IDLE_ACTION_STATE);
  const kind: UploadKind = tutorial.content_type === "pdf" ? "pdf" : tutorial.content_type === "images" ? "image" : "video_file";
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="tutorialId" value={tutorial.id} />
      <DetailsFields kind={kind} tutorial={tutorial} courses={courses} ai={ai} />
      <Button type="submit" disabled={pending}>Save details</Button>
      <FormStatus state={state} />
    </form>
  );
}

/** Retry a failed upload, or replace the file of an unpublished material. */
export function ReplaceFile({ tutorial, failed }: { tutorial: TutorialRow; failed: boolean }) {
  const router = useRouter();
  const kind = tutorial.content_type === "pdf" ? "pdf" : "video_file";
  const [picked, setPicked] = useState<Picked>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    setDone(false);
    const result = await uploadMaterialFile(tutorial.id, kind, picked.file, picked.facts, setProgress);
    setBusy(false);
    setProgress(null);
    if (result.ok) { setDone(true); router.refresh(); } else setError(result.error);
  };

  return (
    <div className="space-y-3">
      <FilePicker kind={kind} onPick={setPicked} disabled={busy} />
      {progress !== null ? <Progress value={progress} label="Uploading" /> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {done ? <p role="status" className="text-sm text-primary">File uploaded and checked.</p> : null}
      <Button type="button" disabled={!picked || busy} onClick={() => void upload()}>
        {busy ? "Uploading…" : failed || !tutorial.storage_path ? "Try again" : "Replace file"}
      </Button>
    </div>
  );
}
