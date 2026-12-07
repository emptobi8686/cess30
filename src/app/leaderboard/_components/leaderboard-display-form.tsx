"use client";

import { useActionState } from "react";
import { FormStatus } from "@/components/shared/form-status";
import { Button } from "@/components/ui/button";
import { setLeaderboardDisplayAction } from "@/features/quests/leaderboard-actions";
import { LEADERBOARD_DISPLAY_OPTIONS, type LeaderboardDisplay } from "@/features/quests/leaderboard-display";
import { IDLE_ACTION_STATE } from "@/lib/action-state";

export function LeaderboardDisplayForm({ current }: { current: LeaderboardDisplay }) {
  const [state, action, pending] = useActionState(setLeaderboardDisplayAction, IDLE_ACTION_STATE);
  return (
    <form action={action} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">How other students see you</legend>
        {LEADERBOARD_DISPLAY_OPTIONS.map((option) => (
          <label key={option.value} className="flex items-start gap-3 text-sm">
            <input
              type="radio"
              name="display"
              value={option.value}
              defaultChecked={option.value === current}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              {option.label}
              <span className="block text-xs text-muted-foreground">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">You always see your own name. Administrators are not ranked.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>Save</Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
