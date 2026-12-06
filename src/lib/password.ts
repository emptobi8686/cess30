/**
 * Password rules shared by registration, the recovery UI and the server action.
 *
 * Supabase Auth enforces the same policy server-side (Authentication settings:
 * minimum length 10; lowercase, uppercase, digits and symbols required). These
 * checks give immediate, plain-language feedback before the request is sent.
 * Keep them in step with the Supabase settings.
 */

export const MIN_PASSWORD_LENGTH = 10;

/** The symbol set Supabase Auth counts towards the "symbols" requirement. */
const SUPABASE_SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";

export const PASSWORD_HINT =
  `At least ${MIN_PASSWORD_LENGTH} characters, with an uppercase letter, a lowercase letter, a number and a symbol.`;

/** Returns a message describing what the password is missing, or null if it meets the policy. */
export function passwordPolicyError(password: string): string | null {
  if (password.length === 0) return "Password is required.";
  const missing: string[] = [];
  if (!/[a-z]/.test(password)) missing.push("a lowercase letter");
  if (!/[A-Z]/.test(password)) missing.push("an uppercase letter");
  if (!/[0-9]/.test(password)) missing.push("a number");
  if (![...password].some((char) => SUPABASE_SYMBOLS.includes(char))) missing.push("a symbol such as ! ? # or @");

  const tooShort = password.length < MIN_PASSWORD_LENGTH;
  if (!tooShort && missing.length === 0) return null;

  const parts: string[] = [];
  if (tooShort) parts.push(`be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (missing.length > 0) parts.push(`include ${joinList(missing)}`);
  return `Password must ${parts.join(" and ")}.`;
}

export function validateNewPassword(
  password: string,
  confirmPassword: string
): string | null {
  if (password.length === 0) return "New password is required.";
  const policyError = passwordPolicyError(password);
  if (policyError) return policyError;
  if (confirmPassword.length === 0) return "Please confirm your new password.";
  if (password !== confirmPassword) return "Passwords do not match.";
  return null;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
