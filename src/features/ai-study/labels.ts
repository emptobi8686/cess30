/** Words for job states, shared by the server page and the client components. */
export type JobState = { status: "queued" | "running" | "succeeded" | "failed" | "cancelled"; error: string | null };

export function jobLabel(job: JobState | null, drafts: number): string | null {
  if (!job) return null;
  if (job.status === "queued") return "Waiting";
  if (job.status === "running") return "Working";
  if (job.status === "failed") return `Failed: ${job.error ?? "Something went wrong."}`;
  if (job.status === "succeeded") return drafts > 0 ? "Ready to review" : "Reviewed";
  return null;
}
