import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

// W5: student problem reports reach the people who handle them; a tutorial reviewer gets a
// review-only workspace.
test.describe("problem reports (W5)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  test("a student reports a timetable error and an admin replies", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");

    const student = await browser.newPage();
    await signIn(student, "placed@e2e.test");
    await student.goto("/settings/report?kind=timetable");
    await student.getByLabel("What is wrong?").fill("The Thursday GET209 lecture is listed in the wrong hall.");
    await student.getByRole("button", { name: "Send report" }).click();
    await expect(student.getByText("Thanks. Your course representative and the administrators can see it.")).toBeVisible();

    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/reports");
    const card = admin.getByRole("listitem").filter({ hasText: "GET209 lecture is listed in the wrong hall" });
    await expect(card.getByText("Paula Placed")).toBeVisible();
    await card.getByLabel("Reply to the student").fill("Corrected to LT2, thanks.");
    await card.getByRole("button", { name: "Mark fixed" }).click();
    // A closed report leaves the Open tab; the Closed tab shows the outcome and the reply.
    await expect(card).toHaveCount(0);
    await admin.goto("/admin/reports?tab=closed");
    await expect(admin.getByText("Fixed: Corrected to LT2, thanks.").first()).toBeVisible();

    await student.reload();
    await expect(student.getByText("Reply: Corrected to LT2, thanks.")).toBeVisible();
  });

  test("students without a staff role cannot open the reports queue", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/admin/reports");
    await expect(page).toHaveURL(/\/access-denied/);
  });
});

test.describe("tutorial reviewers (W5)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");

  test("an appointed reviewer sees only the review queue", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");

    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/staff?q=900000001");
    await admin.getByLabel("Role for Vera Verified").selectOption("tutorial_reviewer");
    await admin.getByLabel("Level").selectOption("200");
    await admin.getByLabel("Reason").fill("Reviews structures tutorials for level 200");
    await admin.getByRole("button", { name: "Grant" }).click();
    await expect(admin.getByText("Tutorial reviewer for level 200 appointed.")).toBeVisible();

    const reviewer = await browser.newPage();
    await signIn(reviewer, "verified@e2e.test");
    await reviewer.goto("/admin/tutorials");
    await expect(reviewer.getByRole("link", { name: "Review queue" })).toBeVisible();
    await expect(reviewer.getByRole("link", { name: "Add material" })).toHaveCount(0);
    await expect(reviewer.getByRole("link", { name: "Drafts" })).toHaveCount(0);
    await reviewer.goto("/admin");
    await expect(reviewer).toHaveURL(/\/access-denied/);
  });
});
