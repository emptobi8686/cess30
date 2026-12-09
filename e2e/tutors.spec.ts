import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";
import { makePdf } from "./support/pdf";
import { makePng } from "./support/png";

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

// Tutor Studio: Carl (appointed above) uploads lecture notes and publishes them directly; a level-300
// student reads them in the PDF viewer and the page is remembered. Runs after the appointment test.
test.describe("Tutor Studio uploads", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");

  test("a tutor uploads a PDF, publishes it, and students at that level read it in the app", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
    test.setTimeout(120_000);

    // The appointment test switched Carl to review; restore the department default.
    const admin = await browser.newPage();
    await signIn(admin, "admin@e2e.test");
    await admin.goto("/admin/staff?q=900000007");
    const row = admin.getByRole("listitem").filter({ hasText: "Carl Carryover" }).filter({ hasText: "Tutor" });
    await row.getByText("Allow direct publishing").click();
    await row.getByLabel("Why (recorded)").fill("Restoring the department default");
    await row.getByRole("button", { name: "Allow direct publishing for Carl Carryover" }).click();
    await expect(admin.getByText("Allowed to publish directly.")).toBeVisible();

    const tutor = await browser.newPage();
    await signIn(tutor, "carry@e2e.test");
    await tutor.goto("/admin/tutorials");
    await tutor.getByRole("link", { name: "Add material" }).click();
    // No R2 in CI: video upload is offered as unavailable, not broken.
    await expect(tutor.getByText("Not available yet: video storage is still being set up.")).toBeVisible();
    await tutor.getByRole("link", { name: /Upload a PDF/ }).click();

    await tutor.getByLabel("PDF file").setInputFiles({ name: "beam-notes.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
    await expect(tutor.getByText(/^3 pages/)).toBeVisible();
    await tutor.getByLabel("Title").fill("Beam deflection notes (e2e)");
    await tutor.getByLabel("Topic").fill("Beams");
    await tutor.getByLabel("Target").selectOption("300");
    await tutor.getByRole("button", { name: "Add", exact: true }).click();
    await tutor.getByRole("button", { name: "Upload as draft" }).click();
    await expect(tutor.getByText("Uploaded and checked.")).toBeVisible({ timeout: 30_000 });
    await expect(tutor.getByText("Lecture notes · 3 pages")).toBeVisible();

    await tutor.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Published." })).toBeVisible();
    const url = tutor.url();
    const id = /\/admin\/tutorials\/([0-9a-f-]{36})/.exec(url)?.[1];
    expect(id).toBeTruthy();

    // Carl is also a level-300 student: the material is in his feed under Lecture notes.
    await tutor.goto("/tutorials?type=notes");
    await expect(tutor.getByRole("link", { name: "Beam deflection notes (e2e)" })).toBeVisible();
    await tutor.goto(`/tutorials/${id}`);
    const viewer = tutor.getByRole("region", { name: /Beam deflection notes \(e2e\) \(PDF\)/ });
    await expect(viewer.getByText("of 3")).toBeVisible({ timeout: 30_000 });
    await viewer.getByRole("button", { name: "Next page" }).click();
    await expect(viewer.getByRole("img", { name: "Page 2 of 3" })).toBeVisible();
    await expect(viewer.getByRole("link", { name: "Download PDF" })).toBeVisible();
    await tutor.waitForTimeout(2500); // the page is saved 1.5 s after turning
    await tutor.reload();
    await expect(tutor.getByRole("img", { name: "Page 2 of 3" })).toBeVisible({ timeout: 30_000 });

    // A level-200 student cannot open it.
    const other = await browser.newPage();
    await signIn(other, "placed@e2e.test");
    // /tutorials streams (loading.tsx), so the status is already 200 when notFound() runs; Next
    // replaces the page with the not-found view instead. Assert that the material stays hidden.
    await other.goto(`/tutorials/${id}`);
    await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(other.getByText("Beam deflection notes (e2e)")).toHaveCount(0);
    await expect(other.getByRole("img", { name: /Page \d+ of/ })).toHaveCount(0);
  });

  test("a tutor uploads an image set, reorders it, publishes it, and students page through it", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
    test.setTimeout(120_000);

    // Carl was allowed to publish directly in the PDF test above.
    const tutor = await browser.newPage();
    await signIn(tutor, "carry@e2e.test");
    await tutor.goto("/admin/tutorials/new");
    await tutor.getByRole("link", { name: /Upload images/ }).click();

    // Picked out of order and with one file that is not an image: sorted by name, the odd one left out.
    await tutor.getByLabel("Image files").setInputFiles([
      { name: "board-2.png", mimeType: "image/png", buffer: makePng(40, 30, [0, 120, 200]) },
      { name: "board-1.png", mimeType: "image/png", buffer: makePng(40, 30, [200, 40, 40]) },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") },
    ]);
    const queued = tutor.getByRole("list", { name: "Images to upload" });
    await expect(queued.getByRole("img")).toHaveCount(2);
    await expect(queued.getByRole("img").first()).toHaveAccessibleName("Image 1: board-1.png");
    await expect(tutor.getByText("notes.txt: Choose JPG, PNG or WebP images.")).toBeVisible();

    await tutor.getByLabel("Title").fill("Levelling board notes (e2e)");
    await tutor.getByLabel("Topic").fill("Levelling");
    await tutor.getByLabel("Target").selectOption("300");
    await tutor.getByRole("button", { name: "Add", exact: true }).click();
    await tutor.getByRole("button", { name: "Upload as draft" }).click();
    await expect(tutor.getByText("Uploaded and checked.")).toBeVisible({ timeout: 30_000 });
    await expect(tutor.getByText("Lecture notes · 2 images")).toBeVisible();

    // Add a third image, then move it to the front.
    await tutor.getByLabel("Choose more images").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: makePng(30, 40, [20, 160, 60]) });
    await tutor.getByRole("button", { name: "Add image", exact: true }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Image added and checked." })).toBeVisible({ timeout: 30_000 });
    await expect(tutor.getByText("Lecture notes · 3 images")).toBeVisible();
    await tutor.getByRole("button", { name: "Move image 3 earlier" }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Image moved to position 2." })).toBeVisible();
    await tutor.getByRole("button", { name: "Move image 2 earlier" }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Image moved to position 1." })).toBeVisible();

    await tutor.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Published." })).toBeVisible();
    await expect(tutor.getByRole("button", { name: /Remove image/ })).toHaveCount(0);
    const id = /\/admin\/tutorials\/([0-9a-f-]{36})/.exec(tutor.url())?.[1];
    expect(id).toBeTruthy();

    // Carl is also a level-300 student: the set is under Images and opens in the image viewer.
    await tutor.goto("/tutorials?type=images");
    await expect(tutor.getByRole("link", { name: "Levelling board notes (e2e)" })).toBeVisible();
    await tutor.goto(`/tutorials/${id}`);
    const viewer = tutor.getByRole("region", { name: "Levelling board notes (e2e) (images)" });
    const shown = viewer.getByRole("img", { name: /image \d+ of 3/ });
    await expect(shown).toHaveAccessibleName("Levelling board notes (e2e), image 1 of 3");
    // The moved image (30 x 40, portrait) now comes first.
    await expect.poll(() => shown.evaluate((img: HTMLImageElement) => (img.complete && img.naturalWidth > 0 ? img.naturalHeight > img.naturalWidth : null)),
      { timeout: 15_000 }).toBe(true);
    await viewer.getByRole("button", { name: "Next image" }).click();
    await expect(shown).toHaveAccessibleName("Levelling board notes (e2e), image 2 of 3");
    await expect(viewer.getByRole("link", { name: "Download image 2" })).toBeVisible();
    await tutor.waitForTimeout(2500); // the place is saved 1.5 s after turning
    await tutor.reload();
    await expect(viewer.getByRole("img", { name: /image \d+ of 3/ })).toHaveAccessibleName("Levelling board notes (e2e), image 2 of 3");

    // A level-200 student cannot open it.
    const other = await browser.newPage();
    await signIn(other, "placed@e2e.test");
    await other.goto(`/tutorials/${id}`);
    await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(other.getByText("Levelling board notes (e2e)")).toHaveCount(0);
  });
});

test.describe("Learn page (W4)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");

  test("sections, topic filter and related tutorials", async ({ page }) => {
    await signIn(page, "placed@e2e.test");
    await page.goto("/tutorials");
    await expect(page.getByRole("heading", { name: "Latest uploads" })).toBeVisible();
    await page.getByRole("region", { name: "Browse by topic" }).getByRole("link", { name: /Beams/ }).click();
    await expect(page).toHaveURL(/topic=Beams/);
    await expect(page.getByRole("heading", { name: "3 results" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Clear" })).toBeVisible();

    await page.goto("/tutorials/00000000-0000-0000-0000-0000000e2e12");
    // Phones show one panel at a time; related tutorials are under Study.
    const studyTab = page.getByRole("tab", { name: /Study/ });
    if (await studyTab.isVisible()) await studyTab.click();
    const related = page.getByRole("region", { name: "Related tutorials" });
    await expect(related.getByRole("link", { name: "Shear force basics" })).toBeVisible();
    await expect(related.getByRole("link", { name: "Bending moments" })).toHaveCount(0);
  });
});
