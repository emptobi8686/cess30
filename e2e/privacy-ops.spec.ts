import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

test.describe("privacy and operations (W7)", () => {
  test("the privacy page is public and linked from sign-in and registration", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "How BLUEPRINT uses your information" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "Privacy", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "What we store" })).toBeVisible();
    await page.goto("/register");
    await expect(page.getByRole("link", { name: "How BLUEPRINT uses your information" })).toHaveAttribute("href", "/privacy");
  });

  test("the health check answers without data", async ({ request }) => {
    test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["checkedAt", "database", "status"]);
    expect(body.status).toBe("ok");
  });

  test("students choose how they appear on the leaderboard", async ({ page }, testInfo) => {
    test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
    test.skip(testInfo.project.name !== "chromium-desktop", "changes state; desktop only");
    await signIn(page, "verified@e2e.test");
    await page.goto("/leaderboard");
    const card = page.getByTestId("leaderboard-display");
    await expect(card.getByLabel(/My initials/)).toBeChecked();
    await card.getByLabel(/^Hidden/).check();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Saved. The leaderboard now shows you as chosen.")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("leaderboard-display").getByLabel(/^Hidden/)).toBeChecked();
    // Put the default back for the other tests.
    await page.getByTestId("leaderboard-display").getByLabel(/My initials/).check();
    await page.getByTestId("leaderboard-display").getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("leaderboard-display").getByText("Saved.", { exact: false })).toBeVisible();
  });
});
