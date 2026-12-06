import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess } from "@/lib/auth/access";
import { AccessDeniedError, assertAccess, ACCESS_DENIED_MESSAGE } from "@/lib/auth/guards";

function ctx(status: string, roles: string[] = []) {
  return resolveAccess("u1", roles.map((role) => ({ role })), { verification_status: status });
}

function deniedWith(code: string) {
  return (error: unknown) =>
    error instanceof AccessDeniedError && error.code === code && error.message === ACCESS_DENIED_MESSAGE;
}

describe("assertAccess", () => {
  test("null context is unauthenticated", () => {
    assert.throws(() => assertAccess(null, "read"), deniedWith("unauthenticated"));
  });

  test("non-admin needing admin is forbidden", () => {
    assert.throws(() => assertAccess(ctx("verified"), "admin"), deniedWith("forbidden"));
  });

  test("suspended student needing read is suspended", () => {
    assert.throws(() => assertAccess(ctx("suspended"), "read"), deniedWith("suspended"));
  });

  test("pending student needing full is forbidden", () => {
    assert.throws(() => assertAccess(ctx("pending"), "full"), deniedWith("forbidden"));
  });

  test("rejected student may read", () => {
    assert.equal(assertAccess(ctx("rejected"), "read").verificationStatus, "rejected");
  });

  test("verified student with full need passes", () => {
    assert.equal(assertAccess(ctx("verified"), "full").userId, "u1");
  });

  test("admin who is still pending as a student passes admin checks", () => {
    assert.equal(assertAccess(ctx("pending", ["student", "admin"]), "admin").isAdmin, true);
  });

  test("admin who is pending as a student is still limited for full student access", () => {
    assert.throws(() => assertAccess(ctx("pending", ["admin"]), "full"), deniedWith("forbidden"));
  });
});

describe("staff guard", () => {
  test("allows admins and course reps, refuses other students", () => {
    const rep = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "level_coordinator", level_code: "200" },
    ]);
    assert.equal(assertAccess(rep, "staff").userId, "u1");
    assert.equal(assertAccess(ctx("verified", ["admin"]), "staff").isAdmin, true);
    assert.throws(() => assertAccess(ctx("verified"), "staff"), AccessDeniedError);
    assert.throws(() => assertAccess(rep, "admin"), AccessDeniedError);
  });
});

describe("calendar guard", () => {
  test("allows admins and calendar editors, refuses course reps and students", () => {
    const editor = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "calendar_editor", level_code: null },
    ]);
    const rep = resolveAccess("u2", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "level_coordinator", level_code: "200" },
    ]);
    assert.equal(assertAccess(editor, "calendar").userId, "u1");
    assert.equal(assertAccess(ctx("verified", ["admin"]), "calendar").isAdmin, true);
    assert.throws(() => assertAccess(rep, "calendar"), deniedWith("forbidden"));
    assert.throws(() => assertAccess(ctx("verified"), "calendar"), deniedWith("forbidden"));
    assert.throws(() => assertAccess(editor, "staff"), deniedWith("forbidden"));
  });

  test("a suspended calendar editor is refused", () => {
    const suspended = resolveAccess("u1", [{ role: "student" }], { verification_status: "suspended" }, [
      { capability: "calendar_editor", level_code: null },
    ]);
    assert.throws(() => assertAccess(suspended, "calendar"), deniedWith("suspended"));
  });
});

describe("tutorial author guard", () => {
  const tutor = (status: string) =>
    resolveAccess("u1", [{ role: "student" }], { verification_status: status }, [{ capability: "tutor", level_code: "200" }]);

  test("allows tutors, course reps and admins; refuses students", () => {
    const rep = resolveAccess("u2", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "level_coordinator", level_code: "200" },
    ]);
    assert.equal(assertAccess(tutor("verified"), "author").userId, "u1");
    assert.equal(assertAccess(rep, "author").userId, "u2");
    assert.equal(assertAccess(ctx("verified", ["admin"]), "author").isAdmin, true);
    assert.throws(() => assertAccess(ctx("verified"), "author"), deniedWith("forbidden"));
  });

  test("a tutor never passes the staff guard (review, reports, removal)", () => {
    assert.throws(() => assertAccess(tutor("verified"), "staff"), deniedWith("forbidden"));
  });

  test("an unverified or suspended tutor is refused", () => {
    assert.throws(() => assertAccess(tutor("pending"), "author"), deniedWith("forbidden"));
    assert.throws(() => assertAccess(tutor("suspended"), "author"), deniedWith("forbidden"));
  });
});

describe("tutorial reviewer guard", () => {
  test("reviewers pass the reviewer guard only", () => {
    const reviewer = resolveAccess("u1", [{ role: "student" }], { verification_status: "verified" }, [
      { capability: "tutorial_reviewer", level_code: "200" },
    ]);
    assert.equal(assertAccess(reviewer, "reviewer").userId, "u1");
    assert.throws(() => assertAccess(reviewer, "author"), deniedWith("forbidden"));
    assert.throws(() => assertAccess(reviewer, "staff"), deniedWith("forbidden"));
    assert.throws(() => assertAccess(ctx("verified"), "reviewer"), deniedWith("forbidden"));
  });
});
