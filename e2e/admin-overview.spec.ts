import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

test.describe("admin overview (BP-025)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("statistics render as numbers, never [object Object]", async ({ page }) => {
    await signIn(page, "admin@e2e.test");
    await page.goto("/admin");
    await expect(page.getByText("[object Object]")).toHaveCount(0);
    await expect(page.getByText("Matric reviews awaiting decision")).toBeVisible();
  });

  test("shows the notification scheduler's health (W6)", async ({ page }) => {
    await signIn(page, "admin@e2e.test");
    await page.goto("/admin");
    const card = page.getByTestId("scheduler-status");
    await expect(card.getByText("Notification scheduler")).toBeVisible();
    await expect(card.getByText(/No runs recorded yet\.|Last run .+\.|Failing: /)).toBeVisible();
  });
});

test.describe("notification settings (W6)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("optional kinds have switches; essential ones are always on", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/settings/notifications");
    for (const label of ["New quests and quest deadlines", "New tutorials", "New academic calendar events"]) {
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("essential-notifications")).toContainText("lecture cancellations");
  });
});
