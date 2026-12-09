"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { markNotificationRead } from "@/features/notifications/actions";
import { createClient } from "@/lib/supabase/client";
import { formatTimestamp } from "@/lib/dates";
import { getSafeActionUrl } from "@/lib/notifications/validation";
import type { AppNotification } from "@/types";

type NotificationSnapshot = {
  userId: string | null;
  unreadCount: number;
  notifications: AppNotification[];
  error: string | null;
};

/** `onUnreadCountChange` lets the shell mirror the count elsewhere (the Updates tab) without a second query. */
export function NotificationsMenu({ onUnreadCountChange }: { onUnreadCountChange?: (count: number) => void } = {}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // A dropped live connection is not a failure to load: the list still shows, with a quiet note.
  const [liveDown, setLiveDown] = useState(false);

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [unreadCount, onUnreadCountChange]);

  const loadNotifications = useCallback(async (): Promise<NotificationSnapshot> => {
    const supabase = createClient();
    const [authResult, countResult, notificationsResult] = await Promise.all([
      supabase.auth.getUser(),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("is_read", false),
      supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    if (authResult.error) {
      console.error("Could not load notification menu.", { code: authResult.error.status });
      return {
        userId: null,
        unreadCount: 0,
        notifications: [],
        error: "Notifications could not be loaded.",
      };
    }
    if (!authResult.data.user) {
      return {
        userId: null,
        unreadCount: 0,
        notifications: [],
        error: "Sign in to view notifications.",
      };
    }
    if (countResult.error || notificationsResult.error) {
      console.error("Could not load notification menu.", {
        code: countResult.error?.code ?? notificationsResult.error?.code,
      });
      return {
        userId: authResult.data.user.id,
        unreadCount: 0,
        notifications: [],
        error: "Notifications could not be loaded.",
      };
    }

    return {
      userId: authResult.data.user.id,
      unreadCount: countResult.count ?? 0,
      notifications: (notificationsResult.data ?? []) as AppNotification[],
      error: null,
    };
  }, []);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null = null;

    const applySnapshot = (snapshot: NotificationSnapshot) => {
      setUnreadCount(snapshot.unreadCount);
      setNotifications(snapshot.notifications);
      setError(snapshot.error);
      setLoading(false);
    };
    const refresh = () => {
      void loadNotifications().then((snapshot) => {
        if (active) applySnapshot(snapshot);
      });
    };

    void loadNotifications().then((snapshot) => {
      if (!active) return;
      applySnapshot(snapshot);
      if (!snapshot.userId || snapshot.error) return;

      const supabase = createClient();
      channel = supabase
        .channel(`notifications-${snapshot.userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${snapshot.userId}`,
          },
          refresh
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") setLiveDown(false);
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setLiveDown(true);
        });
    });

    return () => {
      active = false;
      if (channel) void createClient().removeChannel(channel);
    };
  }, [loadNotifications]);

  // Opening the menu always shows the latest, even without the live connection.
  function changeOpen(next: boolean) {
    setOpen(next);
    if (next) {
      void loadNotifications().then((snapshot) => {
        setUnreadCount(snapshot.unreadCount);
        setNotifications(snapshot.notifications);
        setError(snapshot.error);
        setLoading(false);
      });
    }
  }

  async function openNotification(notification: AppNotification) {
    if (!notification.is_read) {
      const result = await markNotificationRead(notification.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUnreadCount((count) => Math.max(0, count - 1));
      setNotifications((items) =>
        items.map((item) =>
          item.id === notification.id ? { ...item, is_read: true } : item
        )
      );
    }
    setOpen(false);
    router.push(getSafeActionUrl(notification.action_url));
  }

  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="relative"
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
          >
            <Bell className="size-4" />
            {unreadCount > 0 && (
              <span key={unreadCount} className="badge-pop pointer-events-none absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] font-semibold leading-4 text-primary-foreground ring-2 ring-background">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
          <p className="text-sm font-semibold">
            Notifications
            {unreadCount > 0 ? <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{unreadCount} new</span> : null}
          </p>
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-primary hover:underline"
          >
            View all
          </Link>
        </div>
        {error ? (
          <p role="status" className="px-4 py-5 text-sm text-destructive">{error}</p>
        ) : loading ? (
          <p role="status" className="px-4 py-5 text-sm text-muted-foreground">
            Loading notifications…
          </p>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-muted"><Bell aria-hidden className="size-4 text-muted-foreground" /></span>
            <p className="text-sm text-muted-foreground">You’re all caught up.</p>
          </div>
        ) : (
          <ul className="max-h-[min(24rem,60vh)] overflow-y-auto overscroll-contain">
            {notifications.map((notification) => (
              <li key={notification.id} className="border-b border-border/50 last:border-0">
                <Button
                  type="button"
                  variant="ghost"
                  className={`h-auto w-full justify-start whitespace-normal rounded-none px-4 py-3 text-left font-normal ${notification.is_read ? "" : "bg-primary/[0.04]"}`}
                  onClick={() => void openNotification(notification)}
                >
                  <span className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${
                        notification.is_read ? "bg-transparent" : "bg-primary"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm ${notification.is_read ? "font-normal" : "font-semibold"}`}>{notification.title}</span>
                      <span className="mt-0.5 block line-clamp-2 text-xs text-muted-foreground">
                        {notification.message}
                      </span>
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        {formatTimestamp(notification.created_at)}
                      </span>
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {liveDown && !error ? (
          <p className="border-t border-border/70 px-4 py-2 text-[11px] text-muted-foreground">Live updates paused. Reopen this menu to refresh.</p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
