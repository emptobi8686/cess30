/**
 * Student navigation: five destinations that follow how students think about their
 * day (Home, Timetable, Learn, Progress, Updates). Pages keep their own labels; this
 * module says which destination each page belongs to and which tabs a destination has.
 * Pure data, so it is unit-tested and shared by the shell and the loading screens.
 */

export type StudentSection = "Home" | "Timetable" | "Learn" | "Progress" | "Updates";

export const STUDENT_SECTIONS: ReadonlyArray<{ label: StudentSection; href: string }> = [
  { label: "Home", href: "/dashboard" },
  { label: "Timetable", href: "/timetable" },
  { label: "Learn", href: "/tutorials" },
  { label: "Progress", href: "/quests" },
  { label: "Updates", href: "/notifications" },
];

export type SectionTab = { label: string; href: string; page: string };

const TABS: Partial<Record<StudentSection, SectionTab[]>> = {
  Timetable: [
    { label: "Schedule", href: "/timetable", page: "Timetable" },
    { label: "My courses", href: "/timetable/courses", page: "My courses" },
    { label: "Calendar", href: "/timetable/calendar", page: "Academic calendar" },
  ],
  Progress: [
    { label: "My activity", href: "/quests", page: "Quests" },
    { label: "Study plan", href: "/study-planner", page: "Study Planner" },
    { label: "Leaderboard", href: "/leaderboard", page: "Leaderboard" },
  ],
  Updates: [
    { label: "All updates", href: "/notifications", page: "Notifications" },
    { label: "Announcements", href: "/announcements", page: "Announcements" },
  ],
};

/** Page label (as each page passes it to the shell) → its destination. */
const SECTION_OF: Record<string, StudentSection> = {
  Overview: "Home",
  Timetable: "Timetable",
  "My courses": "Timetable",
  "Academic calendar": "Timetable",
  Tutorials: "Learn",
  Quests: "Progress",
  "Study Planner": "Progress",
  Leaderboard: "Progress",
  Notifications: "Updates",
  Announcements: "Updates",
};

/** Path prefix → page label, for screens that only know the URL (loading states). More specific first. */
const PAGE_OF_PATH: ReadonlyArray<[string, string]> = [
  ["/timetable/courses", "My courses"],
  ["/timetable/calendar", "Academic calendar"],
  ["/dashboard", "Overview"],
  ["/timetable", "Timetable"],
  ["/tutorials", "Tutorials"],
  ["/quests", "Quests"],
  ["/study-planner", "Study Planner"],
  ["/leaderboard", "Leaderboard"],
  ["/notifications", "Notifications"],
  ["/announcements", "Announcements"],
  ["/settings", "Settings"],
];

export function sectionForPage(pageLabel: string): StudentSection | null {
  return SECTION_OF[pageLabel] ?? null;
}

export function sectionTabs(section: StudentSection | null): SectionTab[] {
  return section ? (TABS[section] ?? []) : [];
}

export function studentPageForPath(pathname: string): string {
  return PAGE_OF_PATH.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))?.[1] ?? "";
}
