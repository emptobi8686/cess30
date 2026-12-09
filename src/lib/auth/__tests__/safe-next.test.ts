import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { loginRedirectPath, safeNextPath, signedOutRedirectPath } from "@/lib/auth/safe-next";

describe("safeNextPath (BP-020)", () => {
  test("control characters cannot smuggle a protocol-relative URL", () => {
    assert.equal(safeNextPath("/\t/evil.example", "/dashboard"), "/dashboard");
    assert.equal(safeNextPath("/\n/evil.example", "/dashboard"), "/dashboard");
    assert.equal(safeNextPath("/\r/evil.example", "/dashboard"), "/dashboard");
  });
  test("absolute, protocol-relative and backslash URLs fall back", () => {
    assert.equal(safeNextPath("https://evil.example", "/d"), "/d");
    assert.equal(safeNextPath("//evil.example", "/d"), "/d");
    assert.equal(safeNextPath("/\\evil.example", "/d"), "/d");
    assert.equal(safeNextPath(null, "/d"), "/d");
  });
  test("same-origin paths keep their query and hash", () => {
    assert.equal(safeNextPath("/quests?x=1#top", "/d"), "/quests?x=1#top");
    assert.equal(safeNextPath("/reset-password/update", "/d"), "/reset-password/update");
  });
});

describe("loginRedirectPath", () => {
  test("keeps the requested page so sign-in can return to it", () => {
    assert.equal(loginRedirectPath("/quests", ""), "/login?next=%2Fquests");
    assert.equal(loginRedirectPath("/timetable", "?view=week"), "/login?next=%2Ftimetable%3Fview%3Dweek");
  });

  test("plain /login for the dashboard, the default after sign-in", () => {
    assert.equal(loginRedirectPath("/dashboard", ""), "/login");
  });

  test("status pages are not worth returning to", () => {
    assert.equal(loginRedirectPath("/suspended", ""), "/login");
    assert.equal(loginRedirectPath("/access-denied", ""), "/login");
  });

  test("the value it produces survives safeNextPath unchanged", () => {
    const next = new URL(loginRedirectPath("/admin/quests", "?status=pending"), "https://x.test").searchParams.get("next");
    assert.equal(safeNextPath(next, "/dashboard"), "/admin/quests?status=pending");
  });
});

describe("signedOutRedirectPath", () => {
  test("a new visitor opening a shared link lands on the home page, which remembers the link", () => {
    assert.equal(signedOutRedirectPath("/tutorials/abc", "", false), "/?next=%2Ftutorials%2Fabc");
    assert.equal(signedOutRedirectPath("/dashboard", "", false), "/");
    assert.equal(signedOutRedirectPath("/suspended", "", false), "/");
  });

  test("someone who signed in on this browser before goes straight to sign-in", () => {
    assert.equal(signedOutRedirectPath("/tutorials/abc", "", true), "/login?next=%2Ftutorials%2Fabc");
    assert.equal(signedOutRedirectPath("/dashboard", "", true), "/login");
  });
});
