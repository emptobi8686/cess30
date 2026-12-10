"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { useAllowedLevels, useStaffAccess } from "@/components/shared/staff-access";
import { audienceReachAction } from "@/features/audiences/actions";
import { reachMessage } from "@/features/audiences/reach";
import { audienceSummary, hasAudience, toggleAudience } from "@/features/audiences/picker";
import { describeAudience, type AudienceInput } from "@/features/audiences/schema";

type Option = { id: string; label: string; level: string; courseId?: string };
export type AudiencePickerOptions = { courses: Option[]; offerings: Option[] };

const OptionsContext = createContext<AudiencePickerOptions>({ courses: [], offerings: [] });

/** Current-semester offerings the user may schedule for (course reps: their levels). */
export function useOfferingOptions(): Option[] {
  const allowedLevels = useAllowedLevels();
  const options = useContext(OptionsContext);
  return useMemo(() => options.offerings.filter((o) => allowedLevels.includes(o.level)), [options.offerings, allowedLevels]);
}

export function AudienceOptionsProvider({ value, children }: { value: AudiencePickerOptions; children: React.ReactNode }) {
  return <OptionsContext.Provider value={value}>{children}</OptionsContext.Provider>;
}

/** Toggle chip: pressed means "this group can see it". */
function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-(--duration-fast) hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-primary">
      {pressed ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
      {children}
    </button>
  );
}

/**
 * Chooses who can open an announcement, quest or tutorial. Tap a level to add or remove it, or pick a
 * course from the list; a sentence at the top says who can see it. Serialises a JSON list into a hidden
 * input. Course representatives only get targets inside their own levels; the database re-checks.
 */
export function AudiencePicker({
  name,
  defaultValue = [],
  id = "audience",
  levels,
}: {
  name: string;
  defaultValue?: AudienceInput[];
  id?: string;
  /** Overrides the levels on offer (tutorials: staff levels plus tutor levels). */
  levels?: string[];
}) {
  const { isAdmin } = useStaffAccess();
  const staffLevels = useAllowedLevels();
  const allowedLevels = levels ?? staffLevels;
  const options = useContext(OptionsContext);
  const courses = useMemo(() => options.courses.filter((c) => allowedLevels.includes(c.level)), [options.courses, allowedLevels]);
  const offerings = useMemo(() => options.offerings.filter((o) => allowedLevels.includes(o.level)), [options.offerings, allowedLevels]);

  const [rows, setRows] = useState<AudienceInput[]>(defaultValue);
  const [reach, setReach] = useState<{ key: string; count: number | null } | null>(null);
  const rowsKey = JSON.stringify(rows);

  // Ask the database how many students the chosen audiences reach (read-only; staff only).
  useEffect(() => {
    if (rows.length === 0) return;
    let live = true;
    audienceReachAction(JSON.parse(rowsKey)).then(
      (count) => { if (live) setReach({ key: rowsKey, count }); },
      () => { if (live) setReach({ key: rowsKey, count: null }); }
    );
    return () => { live = false; };
  }, [rowsKey, rows.length]);
  const message = reach && reach.key === rowsKey ? reachMessage(reach.count, rows) : null;

  const labels = useMemo(
    () => Object.fromEntries([...options.courses, ...options.offerings].map((o) => [o.id, o.label])),
    [options.courses, options.offerings]
  );
  const summary = audienceSummary(rows, labels);
  const toggle = (row: AudienceInput) => setRows((current) => toggleAudience(current, row));
  const chosenCourses = rows.filter((r) => r.audience_kind === "course" || r.audience_kind === "offering");
  const department = hasAudience(rows, { audience_kind: "department" });

  function addCourse(value: string) {
    const [kind, targetId] = value.split(":");
    if (kind === "offering" && targetId) setRows((c) => hasAudience(c, { audience_kind: "offering", offering_id: targetId }) ? c : [...c, { audience_kind: "offering", offering_id: targetId }]);
    if (kind === "course" && targetId) setRows((c) => hasAudience(c, { audience_kind: "course", course_id: targetId }) ? c : [...c, { audience_kind: "course", course_id: targetId }]);
  }

  return (
    <fieldset className="space-y-4 rounded-lg border border-border/70 p-3 sm:p-4" data-testid="audience-picker">
      <legend className="px-1 text-sm font-semibold">Who sees this</legend>
      <input type="hidden" name={name} value={rowsKey} />

      <div aria-live="polite" data-testid="audience-summary"
        className={summary ? "rounded-md bg-primary/5 px-3 py-2 text-sm" : "rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"}>
        {summary ? (
          <>
            <p><span className="font-medium">Visible to:</span> {summary}</p>
            {message ? (
              <p data-testid="audience-reach"
                className={message.tone === "warn" ? "mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400" : "mt-0.5 text-xs text-muted-foreground"}>
                {message.text}
              </p>
            ) : null}
          </>
        ) : (
          <p className="font-medium">No student can see this yet. Tap a level or choose a course below.</p>
        )}
      </div>

      {isAdmin ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Everyone</p>
          <Chip pressed={department} onClick={() => toggle({ audience_kind: "department" })}>Whole department</Chip>
        </div>
      ) : null}

      {!department && allowedLevels.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Students in a level</p>
          <div className="flex flex-wrap gap-2">
            {allowedLevels.map((level) => {
              const row: AudienceInput = { audience_kind: "level", level_code: level as "100" };
              return <Chip key={level} pressed={hasAudience(rows, row)} onClick={() => toggle(row)}>Level {level}</Chip>;
            })}
          </div>
        </div>
      ) : null}

      {!department && (offerings.length > 0 || courses.length > 0) ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-course`} className="text-xs font-medium text-muted-foreground">Students taking a course</Label>
          {chosenCourses.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Chosen courses">
              {chosenCourses.map((row) => {
                const label = describeAudience(row, labels);
                return (
                  <li key={label} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-primary bg-primary/10 pl-3 pr-1 text-sm font-medium text-primary">
                    {label}
                    <button type="button" aria-label={`Remove ${label}`} onClick={() => toggle(row)}
                      className="flex items-center justify-center rounded-full p-1.5 transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <select id={`${id}-course`} value="" onChange={(e) => { addCourse(e.target.value); e.currentTarget.value = ""; }}
            className="h-9 w-full max-w-sm rounded-lg border border-input bg-background px-2 text-sm">
            <option value="">Add a course…</option>
            {offerings.length > 0 ? (
              <optgroup label="This semester">
                {offerings.map((o) => <option key={o.id} value={`offering:${o.id}`}>{o.label}</option>)}
              </optgroup>
            ) : null}
            {courses.length > 0 ? (
              <optgroup label="Any semester">
                {courses.map((c) => <option key={c.id} value={`course:${c.id}`}>{c.label}</option>)}
              </optgroup>
            ) : null}
          </select>
        </div>
      ) : null}

      {isAdmin ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={hasAudience(rows, { audience_kind: "staff_only" })}
            onChange={() => toggle({ audience_kind: "staff_only" })} />
          <span>Staff only <span className="text-muted-foreground">(for staff notices: leave the levels and courses empty)</span></span>
        </label>
      ) : null}
    </fieldset>
  );
}
