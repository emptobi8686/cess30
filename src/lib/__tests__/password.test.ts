import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { MIN_PASSWORD_LENGTH, passwordPolicyError, validateNewPassword } from "@/lib/password";

const STRONG = "Civil-Eng2026";

describe("password policy", () => {
  test("matches the Supabase minimum length of 10", () => {
    assert.equal(MIN_PASSWORD_LENGTH, 10);
  });

  test("accepts a password with all four character types at the minimum length", () => {
    assert.equal(passwordPolicyError("Abcdef12!x"), null);
  });

  test("rejects a password one character short", () => {
    assert.match(passwordPolicyError("Abcdef12!") ?? "", /at least 10 characters/);
  });

  test("names each missing character type", () => {
    assert.match(passwordPolicyError("abcdefghij") ?? "", /an uppercase letter, a number and a symbol/);
    assert.match(passwordPolicyError("ABCDEFGH1!") ?? "", /include a lowercase letter\./);
    assert.match(passwordPolicyError("Abcdefghi!") ?? "", /include a number\./);
    assert.match(passwordPolicyError("Abcdefghi1") ?? "", /include a symbol/);
  });

  test("combines length and character-type problems in one message", () => {
    assert.equal(
      passwordPolicyError("abc"),
      "Password must be at least 10 characters and include an uppercase letter, a number and a symbol such as ! ? # or @."
    );
  });

  test("only counts symbols Supabase counts", () => {
    // A space or an accented letter is not in Supabase's symbol set.
    assert.match(passwordPolicyError("Abcdefgh1 é") ?? "", /include a symbol/);
    for (const symbol of ["!", "@", "#", "-", "_", "~", "`", "\\", "\"", "'"]) {
      assert.equal(passwordPolicyError(`Abcdefgh1${symbol}`), null, `symbol ${symbol}`);
    }
  });
});

describe("new password validation", () => {
  test("accepts a matching strong password", () => {
    assert.equal(validateNewPassword(STRONG, STRONG), null);
  });

  test("rejects an empty password", () => {
    assert.match(validateNewPassword("", "") ?? "", /required/i);
  });

  test("rejects a password shorter than the minimum", () => {
    const password = "Ab1!".padEnd(MIN_PASSWORD_LENGTH - 1, "x");
    assert.match(validateNewPassword(password, password) ?? "", /at least/i);
  });

  test("rejects a long password that misses a character type", () => {
    assert.match(validateNewPassword("long-enough-password", "long-enough-password") ?? "", /uppercase/);
  });

  test("requires confirmation", () => {
    assert.match(validateNewPassword(STRONG, "") ?? "", /confirm/i);
  });

  test("rejects mismatched confirmation", () => {
    assert.match(validateNewPassword(STRONG, "Different-Pass1") ?? "", /do not match/i);
  });

  test("does not silently trim passwords", () => {
    const password = "  Spaced pass1!  ";
    assert.equal(validateNewPassword(password, password), null);
  });
});
