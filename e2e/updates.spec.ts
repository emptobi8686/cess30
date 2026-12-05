import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

test.describe("Updates (W2)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("filters are links that keep their place", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "What you might have missed" })).toBeVisible();
    const filters = page.getByRole("navigation", { name: "Update filters" });
    await expect(filters.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "page");

    await filters.getByRole("link", { name: "Reminders" }).click();
    await expect(page).toHaveURL(/\/notifications\?filter=reminders$/);
    await expect(filters.getByRole("link", { name: "Reminders" })).toHaveAttribute("aria-current", "page");
  });
});
