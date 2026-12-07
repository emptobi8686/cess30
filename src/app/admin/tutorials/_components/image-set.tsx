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
 *
 * Moves and removals show at once (the list does not wait for the server and then jump, which
 * could put a different image under the tutor's next click); if the server refuses, the list
 * goes back to how it was. The controls stay disabled until the server has answered.
 */
export function ImageSetEditor({ tutorialId, images }: { tutorialId: string; images: Thumb[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [adding, setAdding] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const busy = pending || progress !== null;

  // The order on screen. Follows the server's list whenever it changes and nothing is in flight.
  const serverKey = images.map((i) => i.id).join(",");
  const [order, setOrder] = useState(images);
  const [syncedKey, setSyncedKey] = useState(serverKey);
  if (!pending && serverKey !== syncedKey) {
    setSyncedKey(serverKey);
    setOrder(images);
  }
  const remaining = IMAGE_MAX_COUNT - order.length;

  /** Show `next` now, ask the server, and go back to the current list if it refuses. */
  const change = (next: Thumb[], work: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    const before = order;
    setError(null);
    setStatus(null);
    setOrder(next);
    // The action revalidates this page, so the server's new list arrives with its answer.
    startTransition(async () => {
      const result = await work();
      if (result.ok) setStatus(done);
      else { setOrder(before); setError(result.error ?? "That did not work. Try again."); }
    });
  };

  const move = (index: number, direction: -1 | 1) => {
    const next = [...order];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    change(next, () => moveImageAction(tutorialId, order[index].id, direction), `Image moved to position ${index + direction + 1}.`);
  };

  const remove = (index: number) => {
    change(order.filter((_, i) => i !== index), () => removeImageAction(tutorialId, order[index].id), "Image removed.");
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
      {order.length > 0 ? (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Images in this set">
          {order.map((img, index) => (
            <li key={img.id} className="space-y-1">
              <div className="relative overflow-hidden rounded border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={`Image ${index + 1}`} loading="lazy" className="aspect-square w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-background/90 px-1 text-xs font-medium">{index + 1}</span>
              </div>
              <div className="flex justify-center gap-1">
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} earlier`} disabled={busy || index === 0}
                  onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move image ${index + 1} later`} disabled={busy || index === order.length - 1}
                  onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove image ${index + 1}`} disabled={busy}
                  onClick={() => remove(index)}>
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
