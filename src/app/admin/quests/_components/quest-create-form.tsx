"use client";

import { AudiencePicker } from "@/components/shared/audience-picker";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createQuestAction } from "@/features/quests/actions";
import { IDLE_ACTION_STATE } from "@/lib/action-state";
import { FormStatus } from "./form-status";
import { QUEST_EXAMPLES } from "@/features/quests/examples";

export function QuestCreateForm() {
  const [state, action, pending] = useActionState(createQuestAction, IDLE_ACTION_STATE);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [xp, setXp] = useState("50");
  const [picked, setPicked] = useState<string | null>(null);

  // A created quest clears the form, as it did before the fields could be filled from examples.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.status === "success") {
      setTitle("");
      setDescription("");
      setXp("50");
      setPicked(null);
    }
  }

  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Start from an example (optional)</legend>
        <div className="flex flex-wrap gap-2" data-testid="quest-examples">
          {QUEST_EXAMPLES.map((example) => (
            <button
              key={example.title}
              type="button"
              aria-pressed={picked === example.title}
              onClick={() => {
                setTitle(example.title);
                setDescription(example.description);
                setXp(String(example.xp));
                setPicked(example.title);
              }}
              className="rounded-full border px-3 py-1 text-xs transition-colors hover:border-primary/50 hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              {example.title}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Picking one fills in the form. Change anything before you create it.</p>
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="new-quest-title">Title</Label>
        <Input id="new-quest-title" name="title" minLength={3} maxLength={160} placeholder="e.g. Solve a past exam question" required
          value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="new-quest-description">Description</Label>
        <Textarea id="new-quest-description" name="description" minLength={10} maxLength={1000} placeholder="Say what the student must do and what to upload as proof." required
          value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="new-quest-xp">XP reward</Label>
        <Input id="new-quest-xp" type="number" name="xp_reward" min={1} max={10000} step={1} required
          value={xp} onChange={(e) => setXp(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="new-quest-due">Due date (Lagos time, optional)</Label>
        <Input id="new-quest-due" type="datetime-local" name="due_date" />
      </div>
      <div className="sm:col-span-2"><AudiencePicker name="audiences" id="new-quest-audience" /></div>
      <div className="flex items-center gap-2">
        <input id="new-quest-active" type="checkbox" name="is_active" defaultChecked />
        <Label htmlFor="new-quest-active">Active (visible to students)</Label>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create quest"}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}
