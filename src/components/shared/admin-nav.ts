import { FEATURES } from "@/config/features";

/**
 * Admin navigation entries. `access` says who sees each item:
 *   staff    → administrators and course representatives
 *   admin    → administrators only
 *   calendar → administrators and calendar editors
 *   tutor    → administrators, course representatives, tutors and tutorial reviewers
 */
export const ADMIN_NAV = [
  { label: "Overview", href: "/admin", access: "staff" },
  { label: "Timetable", href: "/admin/timetable", access: "staff" },
  { label: "Calendar", href: "/admin/academic/calendar", access: "calendar" },
  { label: "Announcements", href: "/admin/announcements", access: "staff" },
  { label: "Verifications", href: "/admin/verifications", access: "admin" },
  { label: "Quests", href: "/admin/quests", access: "staff" },
  { label: "Courses", href: "/admin/courses", access: "staff" },
  { label: "Academic", href: "/admin/academic", access: "staff" },
  { label: "Tutorials", href: "/admin/tutorials", access: "tutor" },
  { label: "Reports", href: "/admin/reports", access: "staff" },
  { label: "Staff", href: "/admin/staff", access: "admin" },
] as const;

export type AdminNavLabel = (typeof ADMIN_NAV)[number]["label"];

export type AdminNavAccess = { isAdmin: boolean; isStaff: boolean; canEditCalendar: boolean; isTutor?: boolean };

export function visibleAdminNav(access: AdminNavAccess, features: { tutorials: boolean } = FEATURES) {
  return ADMIN_NAV.filter((item) => {
    if (!features.tutorials && item.label === "Tutorials") return false;
    if (access.isAdmin) return true;
    if (item.access === "staff") return access.isStaff;
    if (item.access === "calendar") return access.canEditCalendar;
    if (item.access === "tutor") return access.isStaff || Boolean(access.isTutor);
    return false;
  });
}

/**
 * Where the "Workspace" menu item leads: the overview for staff, otherwise the first area
 * this person can open (a calendar editor or tutor would be refused at /admin). Null: no workspace.
 */
export function workspaceHref(capabilities: Array<{ capability: string }>): string | null {
  const held = new Set(capabilities.map((row) => row.capability));
  if (held.has("department_admin") || held.has("level_coordinator")) return "/admin";
  if (held.has("calendar_editor")) return "/admin/academic/calendar";
  if (held.has("tutor")) return "/admin/tutorials";
  if (held.has("tutorial_reviewer")) return "/admin/tutorials?tab=review";
  return null;
}
