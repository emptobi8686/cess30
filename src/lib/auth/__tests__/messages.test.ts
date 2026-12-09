import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_MESSAGES, formatOAuthError, messageFromCode, passwordSignInError } from "@/lib/auth/messages";

describe("messageFromCode (BP-040)", () => {
  test("known codes map to fixed copy", () => {
    for (const code of Object.keys(AUTH_MESSAGES)) {
      assert.ok((messageFromCode(code) ?? "").length > 0, code);
    }
  });
  test("arbitrary query text is never rendered", () => {
    assert.equal(messageFromCode("<script>alert(1)</script>"), null);
    assert.equal(messageFromCode("Your account was hacked, call +234…"), null);
    assert.equal(messageFromCode(undefined), null);
    assert.equal(messageFromCode(["oauth_cancelled"]), "Google sign-in was cancelled. Please try again when you are ready.");
  });
});

describe("formatOAuthError returns codes, not provider text", () => {
  test("cancellations", () => {
    assert.equal(formatOAuthError("access_denied", "User cancelled the login prompt"), "oauth_cancelled");
    assert.equal(formatOAuthError(null, "User canceled authentication"), "oauth_cancelled");
  });
  test("existing accounts", () => {
    assert.equal(formatOAuthError("identity_already_exists", "User already registered"), "account_exists");
  });
  test("anything else is a generic sign-in failure", () => {
    assert.equal(formatOAuthError("server_error", "Internal server error occurred"), "signin_failed");
  });
});

describe("passwordSignInError: email sign-in failures in plain words", () => {
  test("an unconfirmed email asks the user to confirm and offers a resend", () => {
    const result = passwordSignInError({ code: "email_not_confirmed", message: "Email not confirmed" });
    assert.deepEqual(result, {
      message: "Your email is not confirmed yet. Open the link we emailed you, or send a new one below.",
      canResend: true,
    });
  });
  test("older servers without a code are recognised by their message", () => {
    assert.equal(passwordSignInError({ message: "Email not confirmed" }).canResend, true);
  });
  test("wrong email or password", () => {
    assert.deepEqual(passwordSignInError({ code: "invalid_credentials", message: "Invalid login credentials" }), {
      message: "The email or password is wrong. Check both, or use Forgot password.",
      canResend: false,
    });
  });
  test("anything else is generic and never echoes server text", () => {
    const result = passwordSignInError({ code: "unexpected_failure", message: "db timeout at 10.0.0.3" });
    assert.equal(result.message, "We couldn't sign you in. Please try again.");
    assert.equal(result.canResend, false);
  });
});
