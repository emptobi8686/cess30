import type { ActionState } from "@/lib/action-state";

/** Inline result of a server action (announced to screen readers). */
export function FormStatus({ state, errorsOnly = false }: { state: ActionState; errorsOnly?: boolean }) {
  if (!state.message) return null;
  // Forms that announce success through ActionToast only show errors here.
  if (errorsOnly && state.status !== "error") return null;
  return (
    <p role="status" className={state.status === "error" ? "text-xs text-destructive" : "text-xs text-primary"}>
      {state.message}
    </p>
  );
}
