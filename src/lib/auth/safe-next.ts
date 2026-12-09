const INTERNAL_ORIGIN = "https://blueprint.invalid";

/**
 * Returns a same-origin path (pathname + search + hash) for post-auth redirects,
 * or the fallback. The WHATWG URL parser strips tab/newline characters, so
 * "/\t/evil.example" would otherwise resolve to "//evil.example" (BP-020):
 * any control character or backslash is rejected outright, and the resolved
 * URL must stay on the internal origin.
 */
export function safeNextPath(value: string | null, fallback: string): string {
  if (!value || !value.startsWith("/")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;

  let url: URL;
  try {
    url = new URL(value, INTERNAL_ORIGIN);
  } catch {
    return fallback;
  }

  if (url.origin !== INTERNAL_ORIGIN) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Where to send a signed-out visitor: the login page, remembering the page they asked
 * for (BP-020 rules apply when it is read back through safeNextPath). The dashboard is
 * already the default after sign-in, so it is not repeated in the address.
 */
export function loginRedirectPath(pathname: string, search: string): string {
  const target = `${pathname}${search}`;
  // The dashboard is the default anyway; status pages are not worth returning to.
  if (target === "/dashboard" || pathname === "/suspended" || pathname === "/access-denied") return "/login";
  return `/login?next=${encodeURIComponent(target)}`;
}

/** Set once someone signs in on this browser, so later signed-out visits go straight to sign-in. */
export const RETURNING_COOKIE = "blueprint-returning";

/**
 * Where to send a signed-out visitor. Someone who has signed in on this browser before goes to the
 * login page; a new visitor (for example someone opening a shared link) sees the home page first,
 * which remembers the link so signing in can return to it.
 */
export function signedOutRedirectPath(pathname: string, search: string, returning: boolean): string {
  const login = loginRedirectPath(pathname, search);
  if (returning) return login;
  const next = new URL(login, "https://blueprint.invalid").searchParams.get("next");
  return next ? `/?next=${encodeURIComponent(next)}` : "/";
}
