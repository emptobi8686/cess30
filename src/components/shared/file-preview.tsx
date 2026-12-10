"use client";

import { useState } from "react";
import { ExternalLink, FileText, ImageOff } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * A picture or PDF someone uploaded (quest files, quest proof). Pictures show as a thumbnail that
 * opens larger in a dialog; PDFs show as a card that opens in a new tab. `href` is an app route
 * that checks access and redirects to a short-lived signed link.
 */
export function FilePreview({
  href,
  kind,
  name,
  label,
  size = "md",
  className,
}: {
  href: string;
  kind: "image" | "pdf";
  /** Shown under the thumbnail or on the card, e.g. the original file name. */
  name: string;
  /** Short words for screen readers and the dialog title, e.g. "Quest picture" or "Ada's proof". */
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const [broken, setBroken] = useState(false);

  if (kind === "pdf") {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer"
        className={cn("group flex max-w-xs items-center gap-3 rounded-lg border bg-muted/30 p-2.5 text-sm transition-colors hover:border-primary/50 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
        <span className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md bg-red-500/10 text-red-700 dark:text-red-300">
          <FileText className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="inline-flex items-center gap-1 text-xs text-primary">
            Open PDF <ExternalLink className="h-3 w-3" aria-hidden />
          </span>
        </span>
        <span className="sr-only">({label}, opens in a new tab)</span>
      </a>
    );
  }

  const thumb = size === "sm" ? "h-16 w-16" : "h-36 w-full max-w-xs";
  if (broken) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer"
        className={cn("flex items-center gap-2 rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground hover:text-foreground", className)}>
        <ImageOff className="h-4 w-4" aria-hidden /> Picture did not load. Open it
        <span className="sr-only">({label}, opens in a new tab)</span>
      </a>
    );
  }

  return (
    <Dialog>
      <DialogTrigger
        render={<button type="button" className={cn("group relative block overflow-hidden rounded-lg border bg-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", thumb, className)} />}
        aria-label={`View ${label} larger`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={href} alt="" loading="lazy" onError={() => setBroken(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        {size === "md" ? (
          <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2 pb-1.5 pt-4 text-xs text-white">{name}</span>
        ) : null}
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription className="truncate">{name}</DialogDescription>
        </DialogHeader>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={href} alt={label} className="mt-2 max-h-[70dvh] w-full rounded-md object-contain bg-muted" />
        <a href={href} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">
          Open full size <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </DialogContent>
    </Dialog>
  );
}
