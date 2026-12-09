/** Words for job states, shared by the server page and the client components. */
export type JobState = { status: "queued" | "running" | "succeeded" | "failed" | "cancelled"; error: string | null };

/** Notes the worker leaves on a job when Google's AI is overloaded (kept here so client code can read them). */
export const AI_BUSY = "Google's AI is busy. Trying again automatically.";
export const AI_BUSY_TOO_LONG = "Google's AI was busy for too long. Try again later.";

export function jobLabel(job: JobState | null, drafts: number): string | null {
  if (!job) return null;
  if (job.status === "queued") return job.error === AI_BUSY ? "In the queue: Google's AI is busy" : "In the queue";
  if (job.status === "running") return "Making questions and flashcards";
  if (job.status === "failed") return `Failed: ${job.error ?? "Something went wrong."}`;
  if (job.status === "succeeded") return drafts > 0 ? "Ready to review" : "Published";
  return null;
}

/** What the Chapters card says while the outline job has not finished. */
export function outlineWaitingText(job: JobState | null): string {
  return job?.status === "queued" && job.error === AI_BUSY
    ? "Google's AI is busy right now. BLUEPRINT keeps trying automatically; you can leave this page."
    : "Finding chapters…";
}

/** Shown under anything the AI is still working on, so a wait does not look like a freeze. */
export const WAIT_HINT = "This page updates by itself. You can leave this page and come back later; the work carries on.";
