import { NextResponse, type NextRequest } from "next/server";
import {
  createDueReminderNotifications,
  enqueueEventNotifications,
} from "@/lib/notifications/delivery";
import { dispatchPendingPushNotifications } from "@/lib/notifications/push";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { recordSchedulerRun } from "@/lib/scheduler/record";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const startedAt = new Date();
  try {
    const reminders = await createDueReminderNotifications();
    const events = await enqueueEventNotifications();
    const pushes = await dispatchPendingPushNotifications();
    const summary = {
      reminders,
      events,
      pushes: {
        notifications: pushes.notifications,
        sent: pushes.sent,
        failed: pushes.failed,
        removed: pushes.removed,
      },
    };
    await recordSchedulerRun("notifications", startedAt, {
      ok: true,
      details: {
        reminders_inserted: reminders.inserted,
        ...events,
        pushes_sent: pushes.sent,
        pushes_failed: pushes.failed,
      },
    });
    return NextResponse.json(summary);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "unknown";
    console.error("Notification scheduler run failed.", { errorName });
    await recordSchedulerRun("notifications", startedAt, { ok: false, error: errorName });
    return NextResponse.json(
      { error: "The notification scheduler could not complete this run." },
      { status: 500 }
    );
  }
}

