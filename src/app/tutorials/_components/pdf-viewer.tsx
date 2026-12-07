"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { nextZoom, resumePage, ZOOM_STEPS } from "@/features/tutorials/materials";
import { recordPdfPageAction } from "@/features/tutorials/student-actions";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";

type Status = "loading" | "ready" | "error";

/**
 * In-app PDF reader built on PDF.js. It shows one page at a time and fetches the file in
 * chunks (HTTP range requests), so a long document opens without downloading all of it first.
 * PDF.js parses the file in a Web Worker, off the main thread, so the page stays responsive.
 */
export function PdfViewer({ tutorialId, src, downloadUrl, title, lastPage, trackProgress = true }: {
  tutorialId: string; src: string; downloadUrl: string | null; title: string; lastPage: number | null;
  /** False in Tutor Studio previews: a tutor checking their upload is not reading progress. */
  trackProgress?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pageInput, setPageInput] = useState("1");

  // Load the document once.
  useEffect(() => {
    let cancelled = false;
    let worker: Worker | null = null;
    let loading: PDFDocumentLoadingTask | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
        pdfjs.GlobalWorkerOptions.workerPort = worker;
        loading = pdfjs.getDocument({ url: src, disableAutoFetch: true, rangeChunkSize: 256 * 1024, enableXfa: false });
        const loaded = await loading.promise;
        if (cancelled) return;
        setDoc(loaded);
        const start = resumePage(lastPage, loaded.numPages);
        setPage(start);
        setPageInput(String(start));
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      void loading?.destroy();
      worker?.terminate();
    };
  }, [src, lastPage]);

  // Fit the page to the available width.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Render the current page.
  useEffect(() => {
    if (!doc || !canvas.current || width === 0) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    setRendering(true);
    (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const cssScale = (width / base.width) * zoom;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = pdfPage.getViewport({ scale: cssScale * ratio });
        const el = canvas.current!;
        el.width = Math.floor(viewport.width);
        el.height = Math.floor(viewport.height);
        el.style.width = `${Math.floor(viewport.width / ratio)}px`;
        el.style.height = `${Math.floor(viewport.height / ratio)}px`;
        task = pdfPage.render({ canvas: el, viewport });
        await task.promise;
      } catch {
        // A cancelled render (page changed quickly) is expected; nothing to report.
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, page, zoom, width]);

  // Remember the page, a moment after the student stops turning pages.
  useEffect(() => {
    if (!doc || !trackProgress) return;
    const timer = window.setTimeout(() => { void recordPdfPageAction(tutorialId, page, doc.numPages); }, 1500);
    return () => window.clearTimeout(timer);
  }, [doc, page, tutorialId, trackProgress]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === frame.current?.parentElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const total = doc?.numPages ?? 0;
  const go = useCallback((n: number) => {
    if (!total) return;
    const next = Math.min(total, Math.max(1, n));
    setPage(next);
    setPageInput(String(next));
  }, [total]);

  const toggleFullscreen = () => {
    const root = frame.current?.parentElement;
    if (!root) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.requestFullscreen?.().catch(() => undefined);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(page + 1); }
    if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(page - 1); }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-muted/40 [&:fullscreen]:rounded-none [&:fullscreen]:bg-background"
      role="region" aria-label={`${title} (PDF)`} tabIndex={0} onKeyDown={onKey}>
      <div className="flex flex-wrap items-center gap-1 border-b bg-background px-2 py-1.5">
        <Button type="button" size="icon" variant="ghost" aria-label="Previous page" disabled={status !== "ready" || page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <form className="flex items-center gap-1 text-sm" onSubmit={(e) => { e.preventDefault(); go(Number(pageInput) || page); }}>
          <label htmlFor="pdf-page" className="sr-only">Page</label>
          <input id="pdf-page" inputMode="numeric" value={pageInput} disabled={status !== "ready"}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, "").slice(0, 4))} onBlur={() => go(Number(pageInput) || page)}
            className="h-8 w-12 rounded-md border border-input bg-background px-1 text-center" />
          <span className="text-muted-foreground">of {total || "…"}</span>
        </form>
        <Button type="button" size="icon" variant="ghost" aria-label="Next page" disabled={status !== "ready" || page >= total} onClick={() => go(page + 1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom out" disabled={status !== "ready" || zoom <= ZOOM_STEPS[0]} onClick={() => setZoom((z) => nextZoom(z, -1))}>
          <ZoomOut className="h-4 w-4" />
        </Button>
        <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom in" disabled={status !== "ready" || zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => setZoom((z) => nextZoom(z, 1))}>
          <ZoomIn className="h-4 w-4" />
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {downloadUrl ? (
            <a href={downloadUrl} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Download PDF">
              <Download className="h-4 w-4" />
            </a>
          ) : null}
          <Button type="button" size="icon" variant="ghost" aria-label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      <div ref={frame} className="relative min-h-[60vh] flex-1 overflow-auto p-2 sm:p-4">
        {status === "loading" ? <p className="py-16 text-center text-sm text-muted-foreground">Opening the PDF…</p> : null}
        {status === "error" ? (
          <p role="alert" className="py-16 text-center text-sm text-destructive">
            This PDF could not be opened. Reload the page to try again{downloadUrl ? ", or download it" : ""}.
          </p>
        ) : null}
        <canvas ref={canvas} className={status === "ready" ? "mx-auto block bg-white shadow-sm" : "hidden"} aria-label={`Page ${page} of ${total}`} role="img" />
        {rendering && status === "ready" ? <span className="sr-only" aria-live="polite">Loading page {page}</span> : null}
      </div>
    </div>
  );
}
