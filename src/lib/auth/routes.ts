import { studentAccessLevel, type AccessContext } from "@/lib/auth/access";

/**
 * Route-level access policy (audit spec Part 3.3, decision 0004 default):
 *   pending / rejected → read-only routes (dashboard, timetable, announcements,
 *                        notifications, settings incl. profile/verification)
 *   suspended          → only /suspended (plus public pages and sign-out)
 *   verified           → every student route
 *   admin              → /admin/*, plus student routes per their own verification status
 *   course rep (staff) → /admin/* except verification, staff and the academic calendar
 *   calendar editor    → /admin/academic/calendar and /admin/academic/sessions (admins too)
 *   tutor / reviewer   → /admin/tutorials (staff too)
 *
 * This is coarse navigation control. Server actions, route handlers and RLS
 * enforce access independently.
 */

export type RouteLevel = "public" | "read" | "full" | "staff" | "admin" | "calendar" | "tutor" | "suspended-page";

export type RouteDecision =
  | { action: "allow" }
  | { action: "redirect"; to: "/suspended" | "/access-denied" | "/dashboard" | "/dashboard?locked=verification" };

const READ_ROUTES = [
  "/dashboard",
  "/timetable",
  "/announcements",
  "/notifications",
  "/settings",
  "/welcome",
] as const;

const FULL_ROUTES = ["/study-planner", "/quests", "/leaderboard", "/tutorials"] as const;

/** Admin areas a course representative never reaches (decision 0004 guardrails). */
const ADMIN_ONLY_ROUTES = ["/admin/verifications", "/admin/staff", "/admin/academic/review"] as const;

/** Term dates and the academic calendar: administrators and calendar editors. */
const CALENDAR_ROUTES = ["/admin/academic/calendar", "/admin/academic/sessions"] as const;

/** The tutorial workspace: staff and tutors. */
const TUTOR_ROUTES = ["/admin/tutorials"] as const;

function matches(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function routeAccessLevel(pathname: string): RouteLevel {
  if (ADMIN_ONLY_ROUTES.some((base) => matches(pathname, base))) return "admin";
  if (CALENDAR_ROUTES.some((base) => matches(pathname, base))) return "calendar";
  if (TUTOR_ROUTES.some((base) => matches(pathname, base))) return "tutor";
  if (matches(pathname, "/admin")) return "staff";
  if (matches(pathname, "/suspended")) return "suspended-page";
  if (FULL_ROUTES.some((base) => matches(pathname, base))) return "full";
  if (READ_ROUTES.some((base) => matches(pathname, base))) return "read";
  return "public";
}

export function routeDecision(ctx: AccessContext, pathname: string): RouteDecision {
  const level = routeAccessLevel(pathname);
  const studentLevel = studentAccessLevel(ctx);

  switch (level) {
    case "public":
      return { action: "allow" };
    case "admin":
      return ctx.isAdmin ? { action: "allow" } : { action: "redirect", to: "/access-denied" };
    case "calendar":
      return ctx.canEditCalendar ? { action: "allow" } : { action: "redirect", to: "/access-denied" };
    case "tutor":
      return ctx.canAuthorTutorials || ctx.canReviewTutorials ? { action: "allow" } : { action: "redirect", to: "/access-denied" };
    case "staff":
      return ctx.isStaff ? { action: "allow" } : { action: "redirect", to: "/access-denied" };
    case "suspended-page":
      return studentLevel === "none"
        ? { action: "allow" }
        : { action: "redirect", to: "/dashboard" };
    case "read":
      return studentLevel === "none"
        ? { action: "redirect", to: "/suspended" }
        : { action: "allow" };
    case "full":
      if (studentLevel === "none") return { action: "redirect", to: "/suspended" };
      // Pending/rejected students land on the dashboard with an explanation, not silently.
      return studentLevel === "full" ? { action: "allow" } : { action: "redirect", to: "/dashboard?locked=verification" };
  }
}

/** Paths the proxy must run on (static so Next can analyse the matcher). */
export const PROTECTED_PREFIXES = [...READ_ROUTES, ...FULL_ROUTES, "/admin", "/suspended"] as const;
