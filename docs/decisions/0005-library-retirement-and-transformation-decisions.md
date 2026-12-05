# 0005 — Library retirement and transformation decisions

**Status:** DECIDED by the project owner on 2026-12-05 ("recommend plan should be implemented"),
accepting the recommendations in the *BLUEPRINT transformation: audit and blueprint* report.

| # | Decision | Answer |
|---|---|---|
| 1 | Library | **Retired as a user-facing feature.** Tutorials (Learn) is the destination for learning content. Not renamed or replaced by another file repository. |
| 2 | Library data | **Kept for now.** Phase L1 (done in this change) removes every page, menu item, API route, feature module, unit test and browser test, and redirects old addresses (`/library*` → `/tutorials`, `/admin/library*` → `/admin`, `/api/library/*` → `/tutorials`). The six tables, four functions, the `library` Storage bucket and the database test `500_library` stay until phase L2, a separate migration that needs explicit approval and starts by exporting the one draft record. Nothing is migrated into Tutorials: the only record is a document draft, not a video. |
| 3 | AI-generated videos | **Still blocked** (decision 0004 item 6 stands). Later, only with a visible "AI-generated" label and an independent review. |
| 4 | Trusted tutors | Tutors marked "may publish without review" may publish within their assigned courses or levels; never AI-generated content. Built in workstream W4. |
| 5 | Course representatives | **Keep direct publishing** of announcements, quests and timetable for their own level (no new approval step). |
| 6 | Direct video uploads | **Not now.** Tutors submit YouTube or Vimeo links (unlisted is fine); a video service is decided only once tutors are active. |

## Consequences in this change (workstreams W0 and W1)

- Security policy: `frame-src` no longer allows the site itself or Supabase Storage (those frames only served the Library PDF preview); only the YouTube privacy-enhanced and Vimeo players remain.
- Student navigation is Home, Timetable, Learn, Progress, Updates. Learn shows Tutorials when `NEXT_PUBLIC_FEATURE_TUTORIALS=true` (after migration 040 is applied) and a "Tutorials are on the way" page until then.
- `replace_audiences` still accepts the Library audience table in the database; the app no longer calls it for Library. Removed with phase L2.
