import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess, studentAccessLevel } from "@/lib/auth/access";

describe("resolveAccess", () => {
  test("admin+student rows resolve isAdmin true (BP-006)", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }, { role: "admin" }], {
      verification_status: "verified",
    });
    assert.equal(ctx.isAdmin, true);
    assert.deepEqual([...ctx.roles].sort(), ["admin", "student"]);
  });

  test("student-only rows resolve isAdmin false", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" });
    assert.equal(ctx.isAdmin, false);
  });

  test("unknown role values are ignored", () => {
    const ctx = resolveAccess("u1", [{ role: "superuser" }], { verification_status: "verified" });
    assert.deepEqual(ctx.roles, []);
    assert.equal(ctx.isAdmin, false);
  });

  test("missing profile resolves to pending", () => {
    assert.equal(resolveAccess("u1", [], null).verificationStatus, "pending");
  });

  test("unknown status resolves to pending", () => {
    assert.equal(
      resolveAccess("u1", [], { verification_status: "weird" }).verificationStatus,
      "pending"
    );
  });

  test("userId is carried through", () => {
    assert.equal(resolveAccess("abc", [], null).userId, "abc");
  });
});

describe("studentAccessLevel", () => {
  test("maps every verification status", () => {
    const cases = [
      ["verified", "full"],
      ["pending", "read"],
      ["rejected", "read"],
      ["suspended", "none"],
    ] as const;
    for (const [status, level] of cases) {
      assert.equal(
        studentAccessLevel(resolveAccess("u", [], { verification_status: status })),
        level,
        status
      );
    }
  });
});

describe("staff capabilities", () => {
  test("collects coordinated levels and ignores unknown capabilities", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "level_coordinator", level_code: "300" },
      { capability: "level_coordinator", level_code: "200" },
      { capability: "wizard", level_code: null },
    ]);
    assert.deepEqual(ctx.staffLevels, ["200", "300"]);
    assert.equal(ctx.isStaff, true);
    assert.equal(ctx.isAdmin, false);
  });

  test("a department_admin capability counts as admin", () => {
    const ctx = resolveAccess("u1", [], { verification_status: "verified" }, [{ capability: "department_admin", level_code: null }]);
    assert.equal(ctx.isAdmin, true);
    assert.equal(ctx.isStaff, true);
  });

  test("calendar_editor allows calendar editing without making the user staff", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "calendar_editor", level_code: null },
    ]);
    assert.equal(ctx.canEditCalendar, true);
    assert.equal(ctx.isStaff, false);
    assert.equal(ctx.isAdmin, false);
  });

  test("admins can edit the calendar; plain students cannot", () => {
    assert.equal(resolveAccess("u1", [{ role: "admin" }], { verification_status: "verified" }).canEditCalendar, true);
    assert.equal(resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }).canEditCalendar, false);
  });

  test("a tutor may author tutorials but is not staff and does not edit the calendar", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "tutor", level_code: "300" },
      { capability: "tutor", level_code: "200" },
    ]);
    assert.deepEqual(ctx.tutorLevels, ["200", "300"]);
    assert.equal(ctx.canAuthorTutorials, true);
    assert.equal(ctx.isStaff, false);
    assert.deepEqual(ctx.staffLevels, []);
    assert.equal(ctx.canEditCalendar, false);
  });

  test("staff author tutorials; plain students do not", () => {
    assert.equal(resolveAccess("u1", [{ role: "admin" }], { verification_status: "verified" }).canAuthorTutorials, true);
    assert.equal(resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }).canAuthorTutorials, false);
  });

  test("a tutorial reviewer reviews but neither writes nor is staff", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "tutorial_reviewer", level_code: "200" },
    ]);
    assert.deepEqual(ctx.reviewerLevels, ["200"]);
    assert.equal(ctx.canReviewTutorials, true);
    assert.equal(ctx.canAuthorTutorials, false);
    assert.equal(ctx.isStaff, false);
  });

  test("one person can be a rep, a tutor and a reviewer at once", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "level_coordinator", level_code: "200" },
      { capability: "tutor", level_code: "300" },
    ]);
    assert.deepEqual(ctx.staffLevels, ["200"]);
    assert.deepEqual(ctx.tutorLevels, ["300"]);
    assert.equal(ctx.isStaff && ctx.canAuthorTutorials && ctx.canReviewTutorials, true);
    assert.equal(ctx.verificationStatus, "verified");
  });

  test("no capabilities means not staff", () => {
    const ctx = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" });
    assert.equal(ctx.isStaff, false);
    assert.deepEqual(ctx.staffLevels, []);
  });
});
