import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { hasSeededSupabase, signIn } from "./support/auth";

const WCAG = ["wcag2a", "wcag2aa"];

test.describe("accessibility: public pages (BP-036)", () => {
  for (const path of ["/", "/login", "/register", "/reset-password", "/this-does-not-exist"]) {
    test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
      // The 220 ms page fade-in starts at 60% opacity; measure contrast on the settled page.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
  }
});

test.describe("accessibility: authenticated pages (BP-036)", () => {
  test.skip(!hasSeededSupabase, "requires the seeded Supabase stack (E2E_SUPABASE=1)");

  const pages: Array<[string, string]> = [
    ["verified@e2e.test", "/dashboard"],
    ["verified@e2e.test", "/timetable"],
    ["placed@e2e.test", "/timetable/courses"],
    ["verified@e2e.test", "/timetable/calendar"],
    ["verified@e2e.test", "/timetable/calendar?view=month"],
    ["verified@e2e.test", "/notifications"],
    ["verified@e2e.test", "/study-planner"],
    ["verified@e2e.test", "/quests"],
    ["verified@e2e.test", "/leaderboard"],
    ["verified@e2e.test", "/settings/profile"],
    ["admin@e2e.test", "/admin"],
    ["admin@e2e.test", "/admin/quests"],
    ["admin@e2e.test", "/admin/verifications"],
    ["admin@e2e.test", "/admin/courses"],
    ["admin@e2e.test", "/admin/academic/calendar"],
    ["admin@e2e.test", "/admin/academic/sessions"],
    ["admin@e2e.test", "/admin/tutorials"],
    ["placed@e2e.test", "/tutorials"],
    ["verified@e2e.test", "/settings/report"],
    ["admin@e2e.test", "/admin/reports"],
    ["admin@e2e.test", "/admin/staff"],
  ];
  for (const [account, path] of pages) {
    test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
      await signIn(page, account);
      // The 220 ms page fade-in starts at 60% opacity; measure contrast on the settled page.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
  }
});
