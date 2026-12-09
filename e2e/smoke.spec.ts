import { expect, test } from "@playwright/test";

test("landing page states independence from UNILAG", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/not an official University of Lagos/i).first()).toBeVisible();
});

test("a new visitor opening a protected link lands on the home page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/$/);
});

test("a shared link takes a new visitor home, and sign-in returns to the link", async ({ page }) => {
  await page.goto("/tutorials?type=notes");
  await expect(page).toHaveURL(/\/\?next=%2Ftutorials%3Ftype%3Dnotes$/);
  await expect(page.getByTestId("shared-link-banner")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to continue" })).toHaveAttribute("href", "/login?next=%2Ftutorials%3Ftype%3Dnotes");
});

test("proxy guards static protected pages (anonymous /suspended → home)", async ({ page }) => {
  // /suspended is a static page with no auth check of its own, so only the
  // proxy can redirect here. This fails if the proxy is not registered.
  await page.goto("/suspended");
  await expect(page).toHaveURL(/\/$/);
});
