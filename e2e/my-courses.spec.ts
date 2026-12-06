import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

// Seed: Paula Placed is confirmed at level 200 and GET209 is offered to 200; Vera has no
// placement for the current session (the seed removes hers).
test.describe("Timetable: My courses (W2)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("a placed student sees their level's courses", async ({ page }) => {
    await signIn(page, "placed@e2e.test");
    await page.goto("/timetable/courses");
    await expect(page.getByRole("heading", { name: "My courses", level: 2 })).toBeVisible();
    await expect(page.getByText("GET209")).toBeVisible();
  });

  test("a student without a level is asked to choose one", async ({ page }, info) => {
    // Vera is the only seeded student without a level, and the placement journey
    // (desktop project) gives her one, so check her before that, on desktop only.
    test.skip(info.project.name !== "chromium-desktop", "depends on Vera having no level yet");
    await signIn(page, "verified@e2e.test");
    await page.goto("/timetable/courses");
    await expect(page.getByText("Choose your level first")).toBeVisible();
    await expect(page.getByRole("link", { name: "Choose your level" })).toHaveAttribute("href", "/settings/profile");
  });
});
