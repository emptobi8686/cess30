/** How a student appears to others on the leaderboard (W7, migration 050). Pure; unit-tested. */
export const LEADERBOARD_DISPLAY_OPTIONS = [
  { value: "full_name", label: "My full name", hint: "Other students see your name and picture." },
  { value: "initials", label: "My initials", hint: "Other students see only your initials, with no picture." },
  { value: "hidden", label: "Hidden", hint: "Other students see “A student”. Your rank and XP still count." },
] as const;

export type LeaderboardDisplay = (typeof LEADERBOARD_DISPLAY_OPTIONS)[number]["value"];

export const DEFAULT_LEADERBOARD_DISPLAY: LeaderboardDisplay = "initials";

export function parseLeaderboardDisplay(value: unknown): LeaderboardDisplay | null {
  return LEADERBOARD_DISPLAY_OPTIONS.some((option) => option.value === value) ? (value as LeaderboardDisplay) : null;
}
