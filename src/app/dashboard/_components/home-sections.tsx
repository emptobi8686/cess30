import Link from "next/link";
import { AlertCircle, CalendarRange, CheckCircle2, ChevronRight, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatTimestamp } from "@/lib/dates";
import type { AttentionItem, ChangeItem } from "@/features/home/core";
import { changedNote, formatEventWhen, kindLabel, type CalendarEvent } from "@/features/calendar/core";
import { cn } from "cn";

const ROW =
  "flex items-center gap-3 px-4 py-3 transition-colors duration-(--duration-fast) hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Things with a deadline or a next step, nearest first. */
export function NeedsAttention({ items }: { items: AttentionItem[] }) {
  return (
    <section aria-labelledby="attention-heading" className="min-w-0">
      <h2 id="attention-heading" className="mb-3 flex items-center gap-2 text-base font-semibold text-foreground">
        <AlertCircle className="h-4 w-4 text-primary" aria-hidden />
        Needs attention
      </h2>
      {items.length === 0 ? (
        <Card className="flex-row items-center gap-3 border-dashed border-border bg-muted/20 px-4 py-3">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="text-sm text-muted-foreground">You&apos;re all caught up: nothing due in the next 7 days.</p>
        </Card>
      ) : (
        <Card className="border-border/80 bg-card py-0">
          <ul className="divide-y divide-border/60">
            {items.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className={ROW}>
                  <span
                    aria-hidden
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      item.tone === "soon" ? "bg-amber-500" : "bg-primary/60"
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                    <span
                      className={cn(
                        "block text-xs",
                        item.tone === "soon" ? "font-medium text-amber-800 dark:text-amber-300" : "text-muted-foreground"
                      )}
                    >
                      {item.detail}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

/** New and changed items since the previous visit. Hidden on a first visit. */
export function WhatChanged({ items, since }: { items: ChangeItem[]; since: string }) {
  return (
    <section aria-labelledby="changes-heading" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="changes-heading" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
          Since your last visit
        </h2>
        <p className="text-xs text-muted-foreground">
          Since {formatTimestamp(since, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing new since then.</p>
      ) : (
        <Card className="border-border/80 bg-card py-0">
          <ul className="divide-y divide-border/60">
            {items.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block text-xs font-medium",
                        item.label === "Lecture cancelled" ? "text-destructive" : "text-primary"
                      )}
                    >
                      {item.label}
                    </span>
                    <span className="block truncate text-sm text-foreground">{item.title}</span>
                  </span>
                  <time className="shrink-0 text-xs text-muted-foreground" dateTime={item.at}>
                    {formatTimestamp(item.at, { day: "numeric", month: "short" })}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

/** Academic calendar events in the next 14 days (registration, exams, holidays, deadlines). */
export function ComingUp({ events }: { events: CalendarEvent[] }) {
  return (
    <section aria-labelledby="coming-up-heading" className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="coming-up-heading" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <CalendarRange className="h-4 w-4 text-primary" aria-hidden />
          Coming up
        </h2>
        <Link href="/timetable/calendar" className="inline-flex min-h-8 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
          Academic calendar
        </Link>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing on the academic calendar in the next two weeks.</p>
      ) : (
        <Card className="border-border/80 bg-card py-0">
          <ul className="divide-y divide-border/60">
            {events.slice(0, 5).map((event) => {
              const cancelled = event.status === "cancelled";
              const changed = changedNote(event);
              return (
                <li key={event.id}>
                  <Link href="/timetable/calendar" className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm font-medium text-foreground", cancelled && "text-muted-foreground line-through")}>
                        {event.title}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatEventWhen(event)} · {kindLabel(event.kind)}
                        {cancelled ? " · Cancelled" : ""}
                      </span>
                      {changed && !cancelled ? (
                        <span className="block text-xs font-medium text-amber-800 dark:text-amber-300">{changed}</span>
                      ) : null}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </section>
  );
}
