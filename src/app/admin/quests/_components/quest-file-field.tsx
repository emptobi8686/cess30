"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { FilePreview } from "@/components/shared/file-preview";
import { Button } from "@/components/ui/button";
import { startQuestFileUploadAction } from "@/features/quests/actions";
import { EVIDENCE_ACCEPT, checkEvidenceUpload } from "@/features/quests/evidence-file";
import { QUEST_FILE_BUCKET, fileKindOf } from "@/features/quests/quest-file";
import { errorState, type ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/client";

type QuestAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Wraps a quest form action: a chosen file is uploaded straight to private storage first, then
 * its path goes to the server with the rest of the form (the server checks it again).
 */
export function withQuestFile(action: QuestAction): QuestAction {
  return async (previous, formData) => {
    const file = formData.get("attachment_file");
    formData.delete("attachment_file");
    if (file instanceof File && file.size > 0) {
      const check = checkEvidenceUpload(file);
      if (!check.ok) return errorState(check.error);
      const started = await startQuestFileUploadAction({ type: check.mime, size: file.size });
      if (!started.ok) return errorState(started.error);
      const { error } = await createClient()
        .storage.from(QUEST_FILE_BUCKET)
        .uploadToSignedUrl(started.data.path, started.data.token, file, { contentType: check.mime });
      if (error) return errorState("The file could not be uploaded. Check your connection and try again.");
      formData.set("attachment_path", started.data.path);
      formData.set("attachment_name", file.name);
    }
    return action(previous, formData);
  };
}

/** Optional picture or PDF for the quest, with a preview of what students will see. */
export function QuestFileField({ id, current }: {
  id: string;
  /** The quest's current file, when editing. */
  current?: { questId: string; path: string | null | undefined; name: string | null | undefined };
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ name: string; url: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removeCurrent, setRemoveCurrent] = useState(false);
  const currentKind = fileKindOf(current?.path);

  useEffect(() => () => { if (picked?.url) URL.revokeObjectURL(picked.url); }, [picked]);

  function choose(file: File | undefined) {
    setError(null);
    setPicked(null);
    if (!file) return;
    const check = checkEvidenceUpload(file);
    if (!check.ok) {
      setError(check.error);
      if (input.current) input.current.value = "";
      return;
    }
    setPicked({ name: file.name, url: check.mime === "application/pdf" ? null : URL.createObjectURL(file) });
  }

  function clear() {
    if (input.current) input.current.value = "";
    setPicked(null);
    setError(null);
  }

  return (
    <fieldset className="space-y-2 rounded-lg border border-border/70 p-3 sm:p-4">
      <legend className="px-1 text-sm font-semibold">Picture or file <span className="font-normal text-muted-foreground">(optional)</span></legend>
      <p className="text-xs text-muted-foreground">A diagram, worksheet or photo students need for this quest. They see it on the quest card.</p>

      {current && currentKind && current.path && !picked ? (
        <div className="flex flex-wrap items-center gap-3">
          {removeCurrent ? (
            <p className="text-sm text-muted-foreground line-through">{current.name}</p>
          ) : (
            <FilePreview href={`/api/quests/files/${current.questId}`} kind={currentKind} name={current.name ?? "Attachment"} label="Quest file" size="sm" />
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="remove_attachment" value="1" checked={removeCurrent} onChange={(e) => setRemoveCurrent(e.target.checked)} className="h-4 w-4" />
            Remove this file
          </label>
        </div>
      ) : null}

      <label htmlFor={id}
        className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 py-3 text-sm hover:bg-muted/40">
        <Paperclip className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="truncate">
          {picked ? picked.name : current?.path ? "Choose a different picture or PDF" : "Choose a picture or PDF (max 10 MB)"}
        </span>
      </label>
      <input ref={input} id={id} name="attachment_file" type="file" accept={EVIDENCE_ACCEPT} className="sr-only"
        onChange={(e) => choose(e.target.files?.[0])} data-testid="quest-file" />

      {picked ? (
        <div className="flex flex-wrap items-center gap-3">
          {picked.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picked.url} alt={`Preview of ${picked.name}`} className="h-16 w-16 rounded-md border object-cover" />
          ) : (
            <span className="flex h-16 w-14 items-center justify-center rounded-md border bg-red-500/10 text-red-700 dark:text-red-300">
              <FileText className="h-6 w-6" aria-hidden />
            </span>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            <X className="mr-1 h-3.5 w-3.5" aria-hidden /> Don&apos;t attach
          </Button>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </fieldset>
  );
}
