import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess, type CapabilityRow } from "@/lib/auth/access";
import { routeAccessLevel, routeDecision } from "@/lib/auth/routes";
import { RETURNING_COOKIE, safeNextPath, signedOutRedirectPath } from "@/lib/auth/safe-next";

const COOKIE_NAME = "blueprint-auth";

/**
 * Coarse route guard (Next.js 16 `proxy` convention; `middleware` is deprecated).
 * Refreshes the Supabase session cookie, sends anonymous users to the home page (new
 * visitors) or /login (people who signed in on this browser before), remembering the page
 * they asked for, sends signed-in visitors of the home page to their dashboard (or the
 * shared page in ?next=), and applies the verification-state route policy from src/lib/auth/routes.ts.
 * Server actions, route handlers and RLS enforce access independently.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The home page is public; only a visitor who already has a session cookie is checked.
  const isHome = pathname === "/";
  if (routeAccessLevel(pathname) === "public" && !(isHome && request.cookies.getAll().some((c) => c.name.startsWith(COOKIE_NAME)))) {
    return NextResponse.next();
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return NextResponse.redirect(new URL("/access-denied", request.url));
  }

  const response = NextResponse.next({ request: { headers: request.headers } });

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: {
      name: COOKIE_NAME,
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (isHome) {
    if (!user || error) return response;
    // A shared link opened while signed in: go straight to it.
    const next = safeNextPath(request.nextUrl.searchParams.get("next"), "/dashboard");
    return rememberReturning(NextResponse.redirect(new URL(next, request.url)));
  }

  if (error || !user) {
    const returning = request.cookies.has(RETURNING_COOKIE);
    return NextResponse.redirect(new URL(signedOutRedirectPath(pathname, request.nextUrl.search, returning), request.url));
  }
  rememberReturning(response);

  const areaLevel = routeAccessLevel(pathname);
  const isStaffArea = areaLevel === "staff" || areaLevel === "admin" || areaLevel === "calendar" || areaLevel === "tutor";
  const [{ data: roleRows }, { data: profile }, capabilities] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.from("profiles").select("verification_status").eq("id", user.id).maybeSingle(),
    // Staff capabilities (course rep, calendar editor, tutor) only matter for the admin area.
    isStaffArea ? supabase.rpc("my_capabilities") : Promise.resolve({ data: [] }),
  ]);

  const decision = routeDecision(
    resolveAccess(user.id, roleRows ?? [], profile ?? null, (capabilities.data ?? []) as CapabilityRow[]),
    pathname
  );

  if (decision.action === "redirect") {
    return rememberReturning(NextResponse.redirect(new URL(decision.to, request.url)));
  }

  return response;
}

/** Marks this browser as having signed in before (no personal data, one year). */
function rememberReturning(response: NextResponse): NextResponse {
  response.cookies.set(RETURNING_COOKIE, "1", {
    maxAge: 60 * 60 * 24 * 365,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  return response;
}

export const config = {
  matcher: [
    "/",
    "/dashboard/:path*",
    "/timetable/:path*",
    "/study-planner/:path*",
    "/announcements/:path*",
    "/quests/:path*",
    "/leaderboard/:path*",
    "/tutorials/:path*",
    "/welcome/:path*",
    "/settings/:path*",
    "/notifications/:path*",
    "/admin/:path*",
    "/suspended/:path*",
  ],
};
