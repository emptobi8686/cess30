import { expect, test } from "@playwright/test";
import { hasSeededSupabase } from "./support/auth";

test.describe("auth page messages (BP-040)", () => {
  test("known codes render fixed copy", async ({ page }) => {
    await page.goto("/login?message=password_updated");
    await expect(page.getByText("Password updated successfully. Sign in with your new password.")).toBeVisible();
  });

  test("arbitrary query text is not rendered", async ({ page }) => {
    await page.goto("/login?error=Your%20account%20is%20locked.%20Call%20%2B2340000");
    await expect(page.getByText("Your account is locked")).toHaveCount(0);
  });

  test("a wrong password gets plain words, not the server's text", async ({ page }) => {
    test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
    await page.goto("/login");
    await page.getByLabel("Email").fill("verified@e2e.test");
    await page.getByLabel("Password", { exact: true }).fill("definitely-not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "The email or password is wrong." })).toBeVisible();
    await expect(page.getByText("Invalid login credentials")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Resend confirmation email" })).toHaveCount(0);
  });
});
