import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

// W4: an admin appoints Carl Carryover (level 300) as a tutor. A tutor writes their own
// tutorials and reaches nothing else in the workspace; trust to publish is a separate, logged step.
test.describe("tutors (W4)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");

  test("admin appoints a tutor who sees only the tutorial workspace", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");

    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/staff?q=900000007");
    await admin.getByLabel("Role for Carl Carryover").selectOption("tutor");
    await admin.getByLabel("Level").selectOption("300");
    await admin.getByLabel("Reason", { exact: true }).fill("Strong in structures; tutoring level 300");
    await admin.getByRole("button", { name: "Grant" }).click();
    await expect(admin.getByText("Tutor for level 300 appointed. They publish directly to level 300.")).toBeVisible();

    const tutor = await browser.newPage();
    await signIn(tutor, "carry@e2e.test");
    await tutor.goto("/admin/tutorials");
    await expect(tutor.getByText("Workspace · Tutorials")).toBeVisible();
    await expect(tutor.getByText("Your tutorials for level 300")).toBeVisible();
    await expect(tutor.getByRole("link", { name: "Add material" })).toBeVisible();
    await expect(tutor.getByRole("link", { name: /^Reported/ })).toHaveCount(0);
    await expect(tutor.getByRole("link", { name: "Announcements" })).toHaveCount(0);
    await tutor.goto("/admin");
    await expect(tutor).toHaveURL(/\/access-denied/);
    await tutor.goto("/admin/announcements");
    await expect(tutor).toHaveURL(/\/access-denied/);

    await admin.reload();
    const row = admin.getByRole("listitem").filter({ hasText: "Carl Carryover" }).filter({ hasText: "Tutor" });
    // Tutors publish directly by default; an administrator can still require review for one tutor.
    await expect(row.getByText("publishes directly")).toBeVisible();
    await row.getByText("Require review for this tutor").click();
    await row.getByLabel("Why (recorded)").fill("Accuracy concerns raised by students");
    await row.getByRole("button", { name: "Require review for Carl Carryover" }).click();
    await expect(admin.getByText("Their tutorials need review again.")).toBeVisible();
    await admin.reload();
    await expect(admin.getByRole("listitem").filter({ hasText: "Carl Carryover" }).getByText("needs review before publishing")).toBeVisible();
  });
});

test.describe("Learn page (W4)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");

  test("sections, topic filter and related tutorials", async ({ page }) => {
    await signIn(page, "placed@e2e.test");
    await page.goto("/tutorials");
    await expect(page.getByRole("heading", { name: "Recently added" })).toBeVisible();
    await page.getByRole("region", { name: "Browse by topic" }).getByRole("link", { name: /Beams/ }).click();
    await expect(page).toHaveURL(/topic=Beams/);
    await expect(page.getByRole("heading", { name: "3 tutorials" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Clear" })).toBeVisible();

    await page.goto("/tutorials/00000000-0000-0000-0000-0000000e2e12");
    const related = page.getByRole("region", { name: "Related tutorials" });
    await expect(related.getByRole("link", { name: "Shear force basics" })).toBeVisible();
    await expect(related.getByRole("link", { name: "Bending moments" })).toHaveCount(0);
  });
});
