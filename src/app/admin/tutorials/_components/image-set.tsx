"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { moveImageAction, removeImageAction } from "@/features/tutorials/material-actions";
import { IMAGE_MAX_COUNT } from "@/features/tutorials/material-file";
import { ImagesPicker } from "./material-form";
import { uploadImages } from "./upload-client";

type Thumb = { id: string; url: string };

/**
 * The images of an unpublished set, in order, with controls to move or remove each one and to
 * add more. Every change goes through the server, which checks the tutor manages the set.
 */
export function ImageSetEditor({ tutorialId, images }: { tutorialId: string; images: Thumb[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [adding, setAdding] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const remaining = IMAGE_MAX_COUNT - images.length;
  const busy = pending || progress !== null;

  const run = (work: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setError(null);
    setStatus(null);
    startTransition(async () => {
      const result = await work();
      if (result.ok) { setStatus(done); router.refresh(); } else setError(result.error ?? "That did not work. Try again.");
    });
  };

  const add = async () => {
    if (adding.length === 0) return;
    setError(null);
    setStatus(null);
    const result = await uploadImages(tutorialId, adding, (fraction, index) => {
      setProgress(`Uploading image ${index + 1} of ${adding.length}: ${Math.round(fraction * 100)}%`);
    });
    setProgress(null);
    setAdding([]);
    setPickerKey((k) => k + 1);
    if (result.ok) setStatus(adding.length === 1 ? "Image added and checked." : `${adding.length} images added and checked.`);
    else setError(result.uploaded > 0 ? `${result.error} The ${result.uploaded} before it were added.` : result.error);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {images.length > 0 ? (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Images in this set">
          {images.map((img, index) => (
            <li key={img.id} className="space-y-1">
              <div className="relative overflow-hidden rounded border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={`Image ${index + 1}`} loading="lazy" className="aspect-square w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-background/90 px-1 text-xs font-medium">{index + 1}</span>
              </div>
              <div className="flex justify-center gap-1">
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} earlier`} disabled={busy || index === 0}
                  onClick={() => run(() => moveImageAction(tutorialId, img.id, -1), `Image moved to position ${index}.`)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} later`} disabled={busy || index === images.length - 1}
                  onClick={() => run(() => moveImageAction(tutorialId, img.id, 1), `Image moved to position ${index + 2}.`)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove image ${index + 1}`} disabled={busy}
                  onClick={() => run(() => removeImageAction(tutorialId, img.id), "Image removed.")}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {remaining > 0 ? (
        <div className="space-y-2">
          <ImagesPicker key={pickerKey} max={remaining} onPick={setAdding} disabled={busy} label="Choose more images" />
          <Button type="button" variant="outline" disabled={busy || adding.length === 0} onClick={() => void add()}>
            {progress ? "Uploading…" : adding.length > 1 ? `Add ${adding.length} images` : "Add image"}
          </Button>
        </div>
      ) : <p className="text-sm text-muted-foreground">This set has the maximum of {IMAGE_MAX_COUNT} images.</p>}
      {progress ? <p className="text-sm text-muted-foreground" aria-live="polite">{progress}</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {status ? <p role="status" className="text-sm text-primary">{status}</p> : null}
    </div>
  );
}
