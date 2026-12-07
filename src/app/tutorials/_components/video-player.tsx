"use client";

import { useEffect, useRef, useState } from "react";
import { resumeAt } from "@/features/tutorials/materials";
import { recordTutorialProgressAction } from "@/features/tutorials/student-actions";

const SAVE_EVERY_MS = 15_000;

/**
 * Plays an uploaded MP4 with the browser's own controls (fullscreen, speed, picture in
 * picture all come from the browser). Saves the position every 15 seconds while playing and
 * whenever playback pauses, ends or the page is closed, and resumes from it next time.
 * The file is delivered exactly as uploaded: there is one quality, not several.
 */
export function VideoPlayer({ tutorialId, src, title, lastPosition, trackProgress = true }: {
  tutorialId: string; src: string; title: string; lastPosition: number | null; trackProgress?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const save = (force: boolean) => {
      const now = Date.now();
      if (!trackProgress) return;
      if (!force && now - lastSave.current < SAVE_EVERY_MS) return;
      if (!Number.isFinite(video.duration) || video.duration <= 0 || video.currentTime <= 0) return;
      lastSave.current = now;
      void recordTutorialProgressAction(tutorialId, video.currentTime, video.duration);
    };
    const onLoaded = () => {
      const at = resumeAt(lastPosition, video.duration);
      if (at > 0) { video.currentTime = at; setResumedFrom(at); }
    };
    const onTime = () => save(false);
    const onStop = () => save(true);
    const onError = () => setError("This video could not be played. Check your connection and reload the page; if it keeps failing, report it.");
    const onHide = () => { if (document.visibilityState === "hidden") save(true); };
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", onStop);
    video.addEventListener("ended", onStop);
    video.addEventListener("error", onError);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", onStop);
      video.removeEventListener("ended", onStop);
      video.removeEventListener("error", onError);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [tutorialId, lastPosition, trackProgress]);

  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border bg-black">
        {/* Captions are not available for uploaded videos yet. */}
        <video ref={ref} src={src} title={title} controls playsInline preload="metadata" controlsList="nodownload"
          className="absolute inset-0 h-full w-full" />
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {resumedFrom ? <p className="text-xs text-muted-foreground">Resumed from {mmss(resumedFrom)}.</p> : null}
    </div>
  );
}
