// Checks the route guard (src/proxy.ts) against the mock personas: login return path,
// home-page redirect, open-redirect refusal, pending-student lock and admin-only areas.
// Usage (with the mock and a dev server on :3100 running): node scripts/ui-harness/check-redirects.mjs
import { chromium } from "playwright";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const cookie = (sub) => `base64-${Buffer.from(JSON.stringify({ access_token: `${b64({ alg: "HS256" })}.${b64({ sub, exp })}.sig`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "r", user: { id: sub } })).toString("base64url")}`;
const who = { anon: null, student: "11111111-1111-4111-8111-111111111111", pending: "33333333-3333-4333-8333-333333333333", admin: "22222222-2222-4222-8222-222222222222" };
const cases = [
  ["anon", "/quests", "/login?next=%2Fquests"],
  ["anon", "/timetable?view=week", "/login?next=%2Ftimetable%3Fview%3Dweek"],
  ["anon", "/dashboard", "/login"],
  ["anon", "/", "/"],
  ["student", "/", "/dashboard"],
  ["student", "/login?next=%2Fquests", "/quests"],
  ["student", "/login?next=%2F%2Fevil.example", "/dashboard"],
  ["student", "/login?next=https%3A%2F%2Fevil.example", "/dashboard"],
  ["pending", "/quests", "/dashboard?locked=verification"],
  ["student", "/admin", "/access-denied"],
  ["admin", "/admin/quests", "/admin/quests"],
  ["student", "/library", "/tutorials"],
  ["student", "/library/00000000-0000-4000-8000-000000001000", "/tutorials"],
  ["admin", "/admin/library", "/admin"],
  ["admin", "/admin/library/new", "/admin"],
];
const browser = await chromium.launch();
let fails = 0;
for (const [w, path, expected] of cases) {
  const ctx = await browser.newContext();
  if (who[w]) await ctx.addCookies([{ name: "blueprint-auth", value: cookie(who[w]), url: "http://localhost:3100" }]);
  const page = await ctx.newPage();
  await page.goto("http://localhost:3100" + path, { waitUntil: "domcontentloaded" });
  const got = new URL(page.url()).pathname + new URL(page.url()).search;
  const ok = got === expected; if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${w} ${path} -> ${got}${ok ? "" : ` (expected ${expected})`}`);
  await ctx.close();
}
await browser.close();
process.exit(fails ? 1 : 0);
