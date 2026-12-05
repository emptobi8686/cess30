"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/features/notifications/actions";
import { UPDATE_FILTERS, type UpdateFilter, type UpdateItem } from "@/features/notifications/updates";
import { addDays, formatTimestamp, getLagosDateString } from "@/lib/dates";
import { cn } from "cn";

function dateGroup(at: string) {
  const date = getLagosDateString(new Date(at));
  const today = getLagosDateString();
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(at));
}

const EMPTY: Record<UpdateFilter, string> = {
  all: "Announcements, reminders and other updates for your account will appear here.",
  unread: "Nothing unread.",
  announcements: "No announcements for you yet.",
  reminders: "No lecture or study reminders yet.",
};

/** Updates: unread first, then everything else by day. Notifications can be marked read or deleted. */
export function NotificationCentre({
  initialUnread,
  initialEarlier,
  filter,
}: {
  initialUnread: UpdateItem[];
  initialEarlier: UpdateItem[];
  filter: UpdateFilter;
}) {
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const [earlier, setEarlier] = useState(initialEarlier);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo(() => {
    const result = new Map<string, UpdateItem[]>();
    for (const item of earlier) {
      const label = dateGroup(item.at);
      result.set(label, [...(result.get(label) ?? []), item]);
    }
    return [...result.entries()];
  }, [earlier]);

  /** Moves an item out of "Unread" (or drops it under the Unread filter). */
  function markLocallyRead(id: string) {
    const item = unread.find((i) => i.notificationId === id);
    setUnread((items) => items.filter((i) => i.notificationId !== id));
    if (item && filter !== "unread") {
      setEarlier((items) => [{ ...item, unread: false }, ...items].sort((a, b) => b.at.localeCompare(a.at)));
    }
  }

  function markRead(id: string, then?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await markNotificationRead(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      markLocallyRead(id);
      then?.();
    });
  }

  function open(item: UpdateItem) {
    if (item.notificationId && item.unread) markRead(item.notificationId, () => router.push(item.href));
    else router.push(item.href);
  }

  function markAllRead() {
    setError(null);
    startTransition(async () => {
      const result = await markAllNotificationsRead();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const moved = unread.map((i) => ({ ...i, unread: false }));
      setUnread([]);
      if (filter !== "unread") setEarlier((items) => [...moved, ...items].sort((a, b) => b.at.localeCompare(a.at)));
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await deleteNotification(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUnread((items) => items.filter((i) => i.notificationId !== id));
      setEarlier((items) => items.filter((i) => i.notificationId !== id));
    });
  }

  function renderItem(item: UpdateItem) {
    return (
      <li key={item.key}>
        <Card className={cn("py-0", item.unread ? "border-primary/30" : "border-border/80")}>
          <CardContent className="flex items-start gap-3 py-3">
            <span
              aria-hidden="true"
              className={cn("mt-2 size-2 shrink-0 rounded-full", item.unread ? "bg-primary" : "bg-border")}
            />
            <button
              type="button"
              className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => open(item)}
              disabled={isPending}
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className={cn("text-foreground", item.unread ? "font-semibold" : "font-medium")}>{item.title}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{item.category}</span>
                {item.unread ? <span className="sr-only">(unread)</span> : null}
              </span>
              <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{item.body}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{formatTimestamp(item.at)}</span>
            </button>
            {item.notificationId ? (
              <div className="flex shrink-0 items-center gap-1">
                {item.unread ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Mark "${item.title}" as read`}
                    onClick={() => markRead(item.notificationId as string)}
                    disabled={isPending}
                  >
                    <Check className="size-4" aria-hidden />
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete "${item.title}"`}
                  onClick={() => remove(item.notificationId as string)}
                  disabled={isPending}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </li>
    );
  }

  const empty = unread.length === 0 && earlier.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Update filters" className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {UPDATE_FILTERS.map(({ key, label }) => (
            <Link
              key={key}
              href={key === "all" ? "/notifications" : `/notifications?filter=${key}`}
              aria-current={filter === key ? "page" : undefined}
              className={cn(
                "inline-flex min-h-8 shrink-0 items-center rounded-lg px-3 text-sm",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              )}
            >
              {label}
              {key === "unread" && unread.length > 0 && filter !== "unread" ? (
                <span className="ml-1.5 tabular-nums">({unread.length})</span>
              ) : null}
            </Link>
          ))}
        </nav>
        <Button type="button" size="sm" variant="outline" onClick={markAllRead} disabled={unread.length === 0 || isPending}>
          <CheckCheck className="mr-2 size-4" aria-hidden />
          Mark all as read
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {empty ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Bell className="size-8 text-muted-foreground" aria-hidden />
            <p className="font-medium">You&apos;re all caught up</p>
            <p className="text-sm text-muted-foreground">{EMPTY[filter]}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {unread.length > 0 ? (
            <section aria-labelledby="updates-unread">
              <h2 id="updates-unread" className="mb-2 text-xs font-semibold tracking-wide text-primary uppercase">
                Unread
              </h2>
              <ul className="space-y-2">{unread.map(renderItem)}</ul>
            </section>
          ) : null}
          {groups.map(([label, items], index) => (
            <section key={label} aria-labelledby={`updates-group-${index}`}>
              <h2 id={`updates-group-${index}`} className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {label}
              </h2>
              <ul className="space-y-2">{items.map(renderItem)}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
