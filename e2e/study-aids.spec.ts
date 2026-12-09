import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";
import { makePdf } from "./support/pdf";

// AI study aids (phase 1) with the fake AI provider (AI_FAKE_PROVIDER=1): its replies come from
// e2e/fixtures/ai-fake.json, which holds 15 questions (2 flagged as calculations) and 12 flashcards.
const CRON = `Bearer ${process.env.CRON_SECRET ?? ""}`;
const EDITED = "Which statement about the liquid limit is correct? (edited in e2e)";

async function uploadPdf(page: Page, title: string, opts: { sourceOnly?: boolean; level?: string } = {}): Promise<string> {
  await page.goto("/admin/tutorials/new?type=pdf");
  await page.getByLabel("PDF file").setInputFiles({ name: "soil-notes.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(page.getByText(/^3 pages/)).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Topic").fill("Soil mechanics");
  await expect(page.getByLabel("Make practice questions and flashcards with AI")).toBeChecked();
  await expect(page.getByText(/^The file is sent to Google Gemini to make questions and flashcards\./)).toBeVisible();
  if (opts.sourceOnly) await page.getByLabel("Source only: students never see this file").check();
  if (opts.level) await page.getByLabel("Level", { exact: true }).selectOption(opts.level);
  await page.getByRole("button", { name: "Upload as draft" }).click();
  await expect(page.getByText("Uploaded and checked.")).toBeVisible({ timeout: 30_000 });
  const id = /\/admin\/tutorials\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  expect(id).toBeTruthy();
  return id!;
}

/** Runs the worker the way the scheduler does, until no job is left (other specs may queue jobs too). */
async function runWorker(request: APIRequestContext) {
  for (let i = 0; i < 10; i += 1) {
    const response = await request.post("/api/cron/ai-jobs", { headers: { authorization: CRON } });
    expect(response.status()).toBe(200);
    const body = (await response.json()) as Record<string, number>;
    if (!body.succeeded && !body.failed && !body.retry) return;
  }
}

test.describe("study aids (AI, phases 1–2)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");
  test.skip(process.env.NEXT_PUBLIC_FEATURE_TUTORIALS !== "true", "Tutorials are switched off (NEXT_PUBLIC_FEATURE_TUTORIALS)");
  test.skip(process.env.AI_FAKE_PROVIDER !== "1" || !process.env.CRON_SECRET, "needs the fake AI provider and CRON_SECRET");

  test("the scheduler route refuses calls without the secret", async ({ request }) => {
    expect((await request.post("/api/cron/ai-jobs")).status()).toBe(401);
    expect((await request.post("/api/cron/ai-jobs", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
  });

  test("questions and flashcards made from a PDF go to students at once, and the tutor can fix them", async ({ browser, request }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
    test.setTimeout(180_000);

    const tutor = await browser.newPage();
    await signIn(tutor, "admin@e2e.test");
    const id = await uploadPdf(tutor, "Soil consistency notes (AI e2e)", { level: "200" });

    await tutor.getByRole("link", { name: "Study aids" }).click();
    await expect(tutor).toHaveURL(new RegExp(`/admin/tutorials/${id}/study-aids$`));
    await expect(tutor.getByText("Finding chapters…")).toBeVisible();

    // A 3-page PDF is one chapter, chosen automatically; the worker drafts it.
    await runWorker(request);
    await tutor.reload();
    const chapters = tutor.getByTestId("ai-chapters");
    await expect(chapters.getByText("Pages 1–3", { exact: true })).toBeVisible();
    await expect(chapters.getByText("Published", { exact: true })).toBeVisible();
    // Everything goes to students at once, calculation questions included (still marked for the tutor).
    await expect(tutor.getByTestId("ai-summary")).toHaveText("15 questions and 12 flashcards published");
    await expect(tutor.getByText("Check this answer", { exact: true })).toHaveCount(2);
    await expect(tutor.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);

    // The tutor can still fix one and remove one.
    const items = tutor.getByTestId("ai-question");
    await items.filter({ hasText: "(e2e 3)" }).getByRole("button", { name: "Remove" }).click();
    await expect(items.filter({ hasText: "(e2e 3)" })).toHaveCount(0);
    await items.filter({ hasText: "(e2e 1)" }).getByRole("button", { name: "Edit" }).click();
    // In edit mode the stem is inside a text box, so find the open form by its fields.
    await tutor.getByLabel("Question", { exact: true }).fill(EDITED);
    await tutor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(items.filter({ hasText: "(edited in e2e)" })).toHaveCount(1);

    await tutor.reload();
    await expect(tutor.getByTestId("ai-summary")).toHaveText("14 questions and 12 flashcards published");

    // The edit was kept (read with the service role, like an operator would).
    const rows = await request.get(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/ai_questions?select=stem,status&tutorial_id=eq.${id}&status=eq.approved`,
      { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}` } },
    );
    expect((await rows.json()) as Array<{ stem: string }>).toContainEqual({ stem: EDITED, status: "approved" });

    // People who do not manage the material see nothing. Paula is a level-200 course rep by now
    // (staff.spec), so she passes the workspace check and gets "Page not found" (the admin pages
    // stream, so the address stays). Vera is a plain student and is sent away.
    const rep = await browser.newPage();
    await signIn(rep, "placed@e2e.test");
    await rep.goto(`/admin/tutorials/${id}/study-aids`);
    await expect(rep.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(rep.getByTestId("ai-summary")).toHaveCount(0);
    await expect(rep.getByText("Check this answer", { exact: true })).toHaveCount(0);

    const student = await browser.newPage();
    await signIn(student, "verified@e2e.test");
    await student.goto(`/admin/tutorials/${id}/study-aids`);
    await expect(student.getByTestId("ai-summary")).toHaveCount(0);
    await expect(student.getByText("Check this answer", { exact: true })).toHaveCount(0);

    // Phase 2: once published to level 200, its students practise with the 14 published questions.
    // The audience is added only now: a level-200 course rep manages level-200 materials, so the
    // checks above need a material without that audience. The admin cannot approve their own
    // upload, so Paula (course rep for level 200) reviews it before the admin publishes.
    await tutor.goto(`/admin/tutorials/${id}`);
    await tutor.getByLabel("Add audience").selectOption("level");
    await tutor.getByLabel("Target").selectOption("200");
    await tutor.getByRole("button", { name: "Add", exact: true }).click();
    // The picker says how many verified students the audience reaches (Paula is one of them).
    await expect(tutor.getByTestId("audience-reach")).toHaveText(/^Reaches \d+ verified students?\.$/);
    await tutor.getByRole("button", { name: "Save details" }).click();
    await expect(tutor.getByText("Saved.", { exact: true })).toBeVisible();
    await tutor.getByRole("button", { name: "Send for review" }).click();
    // Once in review the page re-renders without this button (and its message goes with it).
    await expect(tutor.getByRole("button", { name: "Send for review" })).toHaveCount(0);

    await rep.goto(`/admin/tutorials/${id}`);
    await rep.getByLabel("Review notes (required)").fill("Checked against the soil mechanics notes.");
    await rep.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(rep.getByText("Approved. It can now be published.")).toBeVisible();

    await tutor.reload();
    await tutor.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "Published." })).toBeVisible();

    await rep.goto(`/tutorials/${id}`);
    const card = rep.getByTestId("practice-card");
    await expect(card.getByText("14 questions from this material.")).toBeVisible();
    await expect(card.getByText("Made with AI from this material. If an answer looks wrong, tell your tutor.")).toBeVisible();

    // Flashcards: 12 published cards, one at a time; turning a card shows its answer.
    const flash = rep.getByTestId("flashcards-card");
    await expect(flash.getByText("12 cards to test your memory.")).toBeVisible();
    await flash.getByRole("link", { name: "Open flashcards" }).click();
    await expect(rep).toHaveURL(new RegExp(`/tutorials/${id}/flashcards$`));
    await expect(rep.getByTestId("flashcards-progress")).toHaveText("Card 1 of 12");
    await rep.getByRole("button", { name: "Show the answer" }).click();
    await expect(rep.getByRole("button", { name: "Show the question" })).toBeVisible();
    await rep.getByRole("button", { name: "Got it" }).click();
    await expect(rep.getByTestId("flashcards-progress")).toHaveText("Card 2 of 12");

    await rep.goto(`/tutorials/${id}`);
    await card.getByRole("button", { name: "Start practice" }).click();
    await expect(rep).toHaveURL(new RegExp(`/tutorials/${id}/practice/[0-9a-f-]{36}$`));
    const attemptUrl = rep.url();
    // One question at a time, with a numbered grid for all 10.
    await expect(rep.getByTestId("practice-nav-item").filter({ visible: true })).toHaveCount(10);
    await expect(rep.getByTestId("practice-question")).toHaveCount(1);
    // Before submitting, no answers or explanations reach the browser (not even in page data).
    const before = await rep.content();
    expect(before).not.toContain("Only the first option describes");
    expect(before).not.toContain("correct_index");

    // Every fixture answer is option A: answer only the first question, submit the rest blank.
    await rep.getByTestId("practice-question").locator("label").first().click();
    await expect(rep.getByRole("button", { name: "Question 1, answered" })).toBeVisible();
    rep.once("dialog", (dialog) => {
      expect(dialog.message()).toBe("You have 9 unanswered questions. Submit anyway?");
      void dialog.accept();
    });
    await rep.getByRole("button", { name: "Submit answers" }).click();
    await expect(rep.getByTestId("practice-score")).toHaveText("1 out of 10");
    await expect(rep.getByTestId("practice-result").filter({ hasText: "Not answered" })).toHaveCount(9);
    await expect(rep.getByTestId("practice-result").first().getByText("Correct", { exact: true })).toBeVisible();
    await expect(rep.getByText(/Only the first option describes/).first()).toBeVisible();

    await rep.goto(`/tutorials/${id}`);
    await expect(rep.getByTestId("practice-card").getByText("Last score: 1/10")).toBeVisible();

    // Someone else's attempt is not found.
    await student.goto(attemptUrl);
    await expect(student.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(student.getByTestId("practice-question")).toHaveCount(0);
  });

  test("a source-only PDF is never offered for publishing", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "state-changing journey runs on one project");
    test.setTimeout(120_000);
    const tutor = await browser.newPage();
    await signIn(tutor, "admin@e2e.test");
    await uploadPdf(tutor, "Soil textbook chapter (source only, e2e)", { sourceOnly: true });
    await expect(tutor.getByText("Source only: this file is never published to students.")).toBeVisible();
    await expect(tutor.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  });
});
