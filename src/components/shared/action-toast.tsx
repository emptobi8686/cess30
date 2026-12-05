"use client";

import { CheckCircle2 } from "lucide-react";
import { useActionState, useEffect, useSyncExternalStore } from "react";
import type { ActionState } from "@/lib/action-state";

/**
 * Success confirmations that outlive the form that produced them. Many actions
 * refresh the page, and the refreshed page often no longer shows the form (a
 * rejected student leaves the queue, an enrolled student shows "Already
 * enrolled"), so an inline message would vanish before anyone reads it.
 */
type Toast = { id: number; message: string };

let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceSuccess(message: string) {
  current = { id: nextId++, message };
  emit();
}

function dismiss(id: number) {
  if (current?.id !== id) return;
  current = null;
  emit();
}

const DISPLAY_MS = 6000;

/** Mounted once in the root layout. */
export function ActionToast() {
  const toast = useSyncExternalStore(subscribe, () => current, () => null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => dismiss(toast.id), DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <div
      key={toast.id}
      role="status"
      className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-sm items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground shadow-(--shadow-card) animate-page-enter lg:bottom-6"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span>{toast.message}</span>
    </div>
  );
}

/**
 * useActionState that also announces a success message app-wide. Use it for forms
 * that may disappear once their action succeeds; show errors inline as usual.
 */
export function useAnnouncedActionState(
  action: (previous: ActionState, formData: FormData) => Promise<ActionState>,
  initial: ActionState
) {
  return useActionState(async (previous: ActionState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "success" && result.message) announceSuccess(result.message);
    return result;
  }, initial);
}
