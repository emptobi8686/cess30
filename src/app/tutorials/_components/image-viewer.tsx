"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { nextZoom, resumePage, ZOOM_STEPS } from "@/features/tutorials/materials";
import { recordPdfPageAction } from "@/features/tutorials/student-actions";

export type ViewerImage = { id: string; url: string; downloadUrl: string | null; width: number | null; height: number | null };

/**
 * Pages through an image set one image at a time, with the same controls as the PDF reader.
 * Only the image on screen and the next one are fetched, so opening a set on mobile data does
 * not download every image at once. The place is remembered like a PDF page.
 */
export function ImageViewer({ tutorialId, images, title, lastPage, trackProgress = true }: {
  tutorialId: string; images: ViewerImage[]; title: string; lastPage: number | null;
  /** False in Tutor Studio previews: a tutor checking their upload is not reading progress. */
  trackProgress?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const total = images.length;
  const [page, setPage] = useState(() => resumePage(lastPage, total));
  const [pageInput, setPageInput] = useState(String(resumePage(lastPage, total)));
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const current = images[page - 1];

  const go = useCallback((n: number) => {
    const next = Math.min(total, Math.max(1, n));
    setPage(next);
    setPageInput(String(next));
  }, [total]);

  // Fetch the next image in the background so turning the page is instant.
  useEffect(() => {
    const next = images[page];
    if (next) {
      const img = new Image();
      img.src = next.url;
    }
  }, [images, page]);

  // Remember the place, a moment after the student stops turning pages.
  useEffect(() => {
    if (!trackProgress || total === 0) return;
    const timer = window.setTimeout(() => { void recordPdfPageAction(tutorialId, page, total); }, 1500);
    return () => window.clearTimeout(timer);
  }, [page, total, tutorialId, trackProgress]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.().catch(() => undefined);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(page + 1); }
    if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(page - 1); }
  };

  if (!current) return null;
  const broken = failed.has(current.id);

  return (
    <div ref={root} className="flex flex-col overflow-hidden rounded-xl border bg-muted/40 [&:fullscreen]:rounded-none [&:fullscreen]:bg-background"
      role="region" aria-label={`${title} (images)`} tabIndex={0} onKeyDown={onKey}>
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-2 py-1.5">
        <Button type="button" size="icon" variant="ghost" aria-label="Previous image" disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <form className="flex items-center gap-1 text-sm" onSubmit={(e) => { e.preventDefault(); go(Number(pageInput) || page); }}>
          <label htmlFor="image-page" className="sr-only">Image</label>
          <input id="image-page" inputMode="numeric" value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, "").slice(0, 2))} onBlur={() => go(Number(pageInput) || page)}
            className="h-8 w-10 rounded-md border border-input bg-background px-1 text-center" />
          <span className="text-muted-foreground">of {total}</span>
        </form>
        <Button type="button" size="icon" variant="ghost" aria-label="Next image" disabled={page >= total} onClick={() => go(page + 1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom out" disabled={zoom <= ZOOM_STEPS[0]} onClick={() => setZoom((z) => nextZoom(z, -1))}>
          <ZoomOut className="h-4 w-4" />
        </Button>
        <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom in" disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => setZoom((z) => nextZoom(z, 1))}>
          <ZoomIn className="h-4 w-4" />
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {current.downloadUrl ? (
            <a href={current.downloadUrl} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label={`Download image ${page}`}>
              <Download className="h-4 w-4" />
            </a>
          ) : null}
          <Button type="button" size="icon" variant="ghost" aria-label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      <div className="relative min-h-[40vh] flex-1 overflow-auto p-2 sm:p-4">
        {broken ? (
          <p role="alert" className="py-16 text-center text-sm text-destructive">
            This image could not be loaded. Reload the page to try again.
          </p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={current.id} src={current.url} alt={`${title}, image ${page} of ${total}`}
            width={current.width ?? undefined} height={current.height ?? undefined}
            style={{ width: `${zoom * 100}%` }}
            className="mx-auto block h-auto max-w-none bg-white shadow-sm"
            onError={() => setFailed((prev) => new Set(prev).add(current.id))} />
        )}
      </div>
    </div>
  );
}
