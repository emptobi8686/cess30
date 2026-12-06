import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

/** A Lagos calendar date `days` from now, as YYYY-MM-DD. */
function lagosDate(days: number): string {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(date);
}

test.describe("academic calendar (W3)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("admin publishes, moves and cancels an event; students see each step", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
    test.setTimeout(120_000);
    const title = `Course registration ${Date.now()}`;

    const admin = await (await browser.newContext()).newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/academic/calendar");
    await expect(admin.getByRole("heading", { name: "Academic calendar" })).toBeVisible();
    await admin.getByLabel("Title", { exact: true }).fill(title);
    await admin.getByLabel("Kind", { exact: true }).selectOption("registration");
    await admin.getByLabel("First day").fill(lagosDate(3));
    await admin.getByLabel("Last day (optional)").fill(lagosDate(5));
    await admin.getByRole("button", { name: "Create draft" }).click();
    await expect(admin).toHaveURL(/\/admin\/academic\/calendar\/[0-9a-f-]{36}/);
    const eventUrl = admin.url().split("?")[0];

    // Drafts stay hidden from students.
    const student = await (await browser.newContext()).newPage();
    await signIn(student, "verified@e2e.test");
    await student.goto("/timetable/calendar");
    await expect(student.getByText(title)).toHaveCount(0);

    await admin.getByRole("button", { name: "Publish" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Published." })).toBeVisible();

    await student.reload();
    const item = student.getByTestId("calendar-event").filter({ hasText: title });
    await expect(item).toBeVisible();
    await expect(item).not.toContainText("Changed on");
    await student.goto("/dashboard");
    await expect(student.getByRole("region", { name: "Coming up" }).getByText(title)).toBeVisible();

    // Moving a published event needs a reason and marks it as changed.
    await admin.goto(eventUrl);
    await admin.getByLabel("First day").fill(lagosDate(4));
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Give a reason for changing the date or place of a published event." })).toBeVisible();
    // React resets the form after each submission, so enter the new date again.
    await admin.getByLabel("First day").fill(lagosDate(4));
    await admin.getByLabel("Reason for the change").fill("Senate moved registration by a day");
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Event saved." })).toBeVisible();

    await student.goto("/timetable/calendar");
    await expect(item).toContainText("Changed on");

    // Cancelling keeps it visible, struck through.
    await admin.goto(eventUrl);
    await admin.getByLabel("Reason (needed to cancel or restore)").fill("Registration portal postponed");
    await admin.getByRole("button", { name: "Cancel event" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Cancelled." })).toBeVisible();
    await admin.reload();
    const history = admin.getByRole("list", { name: "Change history" });
    await expect(history).toContainText("Cancelled");
    await expect(history).toContainText("Registration portal postponed");
    await expect(history).toContainText("Senate moved registration by a day");

    await student.reload();
    await expect(item).toContainText("Cancelled");
    await expect(item.getByText(title)).toHaveCSS("text-decoration-line", "line-through");
  });

  test("a student cannot open the admin calendar", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/admin/academic/calendar");
    await expect(page).toHaveURL(/\/access-denied/);
  });

  test("the calendar tab is part of Timetable", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/timetable/calendar?view=month");
    await expect(page.getByRole("heading", { name: "Academic calendar" })).toBeVisible();
    await expect(page.getByRole("table")).toBeVisible();
  });
});
