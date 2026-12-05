import { DashboardShell } from "@/components/shared/dashboard-shell";
import { NotificationCentre } from "@/components/shared/notifications/notification-centre";
import { PageHeader } from "@/components/shared/page-header";
import { getPublishedAnnouncements } from "@/features/announcements/queries";
import { getNotifications } from "@/features/notifications/queries";
import { mergeUpdates, parseUpdateFilter } from "@/features/notifications/updates";
import { getSafeActionUrl } from "@/lib/notifications/validation";
import { requireUserSession } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function UpdatesPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  await requireUserSession();
  const filter = parseUpdateFilter((await searchParams).filter);
  // Announcements are visible only to verified students (row-level security); for
  // anyone else the list is empty and Updates shows their notifications alone.
  const [notifications, announcements] = await Promise.all([
    getNotifications("all"),
    getPublishedAnnouncements(50).catch(() => []),
  ]);
  const { unread, earlier } = mergeUpdates({ notifications, announcements, filter, safeHref: getSafeActionUrl });

  return (
    <DashboardShell currentLabel="Notifications">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Updates"
          title="What you might have missed"
          description="Announcements, reminders and account updates in one place. Unread first."
        />
        <NotificationCentre key={filter} initialUnread={unread} initialEarlier={earlier} filter={filter} />
      </div>
    </DashboardShell>
  );
}
