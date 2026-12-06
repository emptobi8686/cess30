/**
 * Updates: one history of notifications and announcements, unread first. Pure, so it is
 * unit-tested; the Updates page supplies the rows.
 */
import type { AppNotification } from "@/types";

export type UpdateFilter = "all" | "unread" | "announcements" | "reminders";

export const UPDATE_FILTERS: ReadonlyArray<{ key: UpdateFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "announcements", label: "Announcements" },
  { key: "reminders", label: "Reminders" },
];

export function parseUpdateFilter(value: string | string[] | undefined): UpdateFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return UPDATE_FILTERS.some((f) => f.key === raw) ? (raw as UpdateFilter) : "all";
}

export type UpdateItem = {
  key: string;
  /** Set when the item is a notification, so it can be marked read or deleted. */
  notificationId: string | null;
  category: string;
  title: string;
  body: string;
  href: string;
  unread: boolean;
  at: string;
};

const CATEGORY: Record<AppNotification["notification_type"], string> = {
  lecture_reminder: "Lecture reminder",
  study_reminder: "Study reminder",
  announcement: "Announcement",
  system: "System",
  lecture_change: "Timetable change",
  calendar: "Calendar",
  quest: "Quest",
  quest_deadline: "Quest due",
  quest_decision: "Quest review",
  tutorial: "Tutorial",
};

const REMINDERS = new Set(["lecture_reminder", "study_reminder", "quest_deadline"]);

type NotificationRow = Pick<
  AppNotification,
  "id" | "title" | "message" | "notification_type" | "source_type" | "source_id" | "action_url" | "is_read" | "created_at"
>;
type AnnouncementRow = { id: string; title: string; content: string; published_at: string };

export function mergeUpdates(input: {
  notifications: readonly NotificationRow[];
  announcements: readonly AnnouncementRow[];
  filter: UpdateFilter;
  safeHref: (url: string | null) => string;
}): { unread: UpdateItem[]; earlier: UpdateItem[] } {
  const { filter } = input;
  // An announcement that reached the student as a notification is shown once, as that notification.
  const notified = new Set(
    input.notifications.filter((n) => n.source_type === "announcement" && n.source_id).map((n) => n.source_id as string)
  );

  const items: UpdateItem[] = [];
  for (const n of input.notifications) {
    if (filter === "announcements" && n.notification_type !== "announcement") continue;
    if (filter === "reminders" && !REMINDERS.has(n.notification_type)) continue;
    if (filter === "unread" && n.is_read) continue;
    items.push({
      key: `n-${n.id}`,
      notificationId: n.id,
      category: CATEGORY[n.notification_type] ?? "Update",
      title: n.title,
      body: n.message,
      href: input.safeHref(n.action_url),
      unread: !n.is_read,
      at: n.created_at,
    });
  }
  // Announcements have no read state of their own, so they never count as unread.
  if (filter === "all" || filter === "announcements") {
    for (const a of input.announcements) {
      if (notified.has(a.id)) continue;
      items.push({
        key: `a-${a.id}`,
        notificationId: null,
        category: "Announcement",
        title: a.title,
        body: a.content,
        href: "/announcements",
        unread: false,
        at: a.published_at,
      });
    }
  }

  const newestFirst = (a: UpdateItem, b: UpdateItem) => b.at.localeCompare(a.at);
  return {
    unread: items.filter((i) => i.unread).sort(newestFirst),
    earlier: items.filter((i) => !i.unread).sort(newestFirst),
  };
}
