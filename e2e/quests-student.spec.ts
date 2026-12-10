import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";
import { makePng } from "./support/png";

test.describe("student quest submission and cancellation (BP-009, BP-029)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.describe.configure({ mode: "serial" });

  const title = `E2E open quest ${Date.now()}`;

  test("admin publishes a quest", async ({ page }) => {
    await signIn(page, "admin@e2e.test");
    await page.goto("/admin/quests");
    await page.getByLabel("Title", { exact: true }).first().fill(title);
    await page.getByLabel("Description").first().fill("Upload a link to your drawing sheet.");
    // E4: choose who sees the quest (the admin taps Whole department).
    await page.getByTestId("audience-picker").first().getByRole("button", { name: "Whole department" }).click();
    await page.getByRole("button", { name: "Create quest" }).click();
    await expect(page.getByRole("status").first()).toContainText("created");
  });

  test("verified student submits, sees pending, cancels and can resubmit", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/quests");
    const card = page.locator("div", { hasText: title }).filter({ has: page.getByRole("button", { name: "Submit evidence" }) }).last();
    await card.getByRole("button", { name: "Submit evidence" }).click();
    await page.getByLabel("Or paste a link").fill("https://drive.google.com/e2e-evidence");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByRole("status").first()).toContainText("Evidence submitted");

    await page.reload();
    await page.getByRole("button", { name: "Cancel submission" }).first().click();
    await expect(page.getByRole("status").first()).toHaveText("Submission cancelled.");
    await page.reload();
    await expect(page.getByRole("button", { name: "Submit evidence" }).first()).toBeVisible();
  });
});

test.describe("rejected quest can be resubmitted (W2)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.describe.configure({ mode: "serial" });

  const title = `E2E resubmit quest ${Date.now()}`;

  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
  });

  test("admin publishes, student submits, admin rejects", async ({ browser }) => {
    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/quests");
    await admin.getByLabel("Title", { exact: true }).first().fill(title);
    await admin.getByLabel("Description").first().fill("Upload a photo of your site sketch.");
    await admin.getByTestId("audience-picker").first().getByRole("button", { name: "Whole department" }).click();
    await admin.getByRole("button", { name: "Create quest" }).click();
    await expect(admin.getByRole("status").first()).toContainText("created");

    const student = await browser.newPage();
    await signIn(student, "verified@e2e.test");
    await student.goto("/quests");
    const card = student.locator("div", { hasText: title }).filter({ has: student.getByRole("button", { name: "Submit evidence" }) }).last();
    await card.getByRole("button", { name: "Submit evidence" }).click();
    await student.getByLabel("Or paste a link").fill("https://drive.google.com/e2e-first-attempt");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").first()).toContainText("Evidence submitted");

    await admin.goto("/admin/quests?status=pending");
    const row = admin.getByRole("row").filter({ hasText: title });
    await row.getByPlaceholder("Reason (12+ characters)").fill("The sketch is missing a scale bar.");
    await row.getByLabel("Confirm rejection").check();
    await row.getByRole("button", { name: "Reject" }).click();
    // Once reviewed, the submission leaves the pending list and is listed under Rejected.
    await expect(row).toHaveCount(0);
    await admin.goto("/admin/quests?status=rejected");
    await expect(admin.getByRole("row").filter({ hasText: title })).toContainText("The sketch is missing a scale bar.");
  });

  test("student sees the reason and resubmits", async ({ page }) => {
    await signIn(page, "verified@e2e.test");
    await page.goto("/quests");
    const card = page.locator("div", { hasText: title }).filter({ has: page.getByRole("button", { name: "Resubmit evidence" }) }).last();
    await expect(card.getByText("The sketch is missing a scale bar.")).toBeVisible();
    await card.getByRole("button", { name: "Resubmit evidence" }).click();
    await page.getByLabel("Or paste a link").fill("https://drive.google.com/e2e-second-attempt");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByRole("status").first()).toContainText("Evidence submitted");

    await page.reload();
    const after = page.locator("div", { hasText: title }).filter({ hasText: "Waiting for review." }).last();
    await expect(after).toBeVisible();
  });
  test("a quest picture reaches students, and photo proof reaches the reviewer", async ({ browser }) => {
    const pictureQuest = `E2E picture quest ${Date.now()}`;
    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/quests");
    await admin.getByLabel("Title", { exact: true }).first().fill(pictureQuest);
    await admin.getByLabel("Description").first().fill("Find the support reactions in the attached beam diagram.");
    await admin.getByTestId("quest-file").first().setInputFiles({ name: "beam-diagram.png", mimeType: "image/png", buffer: makePng(60, 40, [30, 90, 200]) });
    await expect(admin.getByRole("img", { name: "Preview of beam-diagram.png" })).toBeVisible();
    await admin.getByTestId("audience-picker").first().getByRole("button", { name: "Whole department" }).click();
    await admin.getByRole("button", { name: "Create quest" }).click();
    await expect(admin.getByRole("status").first()).toContainText("created");

    const student = await browser.newPage();
    await signIn(student, "verified@e2e.test");
    await student.goto("/quests");
    const card = student.locator("div", { hasText: pictureQuest }).filter({ has: student.getByRole("button", { name: "Submit evidence" }) }).last();
    await card.getByRole("button", { name: `View File for ${pictureQuest} larger` }).click();
    const big = student.getByRole("dialog").getByRole("img", { name: `File for ${pictureQuest}` });
    await expect(big).toBeVisible();
    // The picture really loaded through the access-checked link.
    await expect.poll(() => big.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(60);
    await student.keyboard.press("Escape");

    await card.getByRole("button", { name: "Submit evidence" }).click();
    await student.getByRole("dialog").getByTestId("evidence-file").setInputFiles({ name: "my-answer.png", mimeType: "image/png", buffer: makePng(40, 40, [200, 60, 30]) });
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").first()).toContainText("Evidence submitted");

    await admin.goto("/admin/quests?status=pending");
    const row = admin.getByRole("row").filter({ hasText: pictureQuest });
    await row.getByRole("button", { name: /View .*'s proof larger/ }).click();
    const proof = admin.getByRole("dialog").getByRole("img", { name: /'s proof$/ });
    await expect.poll(() => proof.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(40);
  });
});
