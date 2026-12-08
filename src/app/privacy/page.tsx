import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy · BLUEPRINT",
  description: "What BLUEPRINT stores about you, who can see it, and how to ask about it.",
};

/*
 * Facts only: each item below matches a table or feature in this codebase. The contact
 * and retention sections are placeholders for the department to complete; do not fill
 * them in without the department's decision.
 */
const STORED: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Your account",
    body: "Your email address and sign-in details, handled by Supabase Auth. If you sign in with Google, we receive your name, email address and Google profile picture. We do not request access to anything else in your Google account.",
  },
  {
    title: "Your profile",
    body: "Your full name, an optional nickname, your matric number, department and level, and an optional profile picture. The department uses your matric number only to verify that you are a student.",
  },
  {
    title: "Your academic record in BLUEPRINT",
    body: "Your level placement for each session and the course offerings you are enrolled in, so the timetable, quests, tutorials and announcements you see match your courses.",
  },
  {
    title: "Your study activity",
    body: "Study sessions you add to the planner, quests you submit (including any evidence link or file you upload), the XP you earn, tutorials you save and how far you have watched them.",
  },
  {
    title: "Notifications",
    body: "The notifications we send you, your notification settings and, if you turn on push notifications, a push subscription for each device (the browser's delivery address and keys, and a device label).",
  },
  {
    title: "Problem reports",
    body: "Anything you send through Report a problem, and the reply from the staff member who handles it.",
  },
];

const SEEN_BY: ReadonlyArray<string> = [
  "Other students see your leaderboard entry as you choose on the Leaderboard page: your full name, your initials (the default) or hidden. They never see your matric number or email address.",
  "Course representatives and department administrators see the information they need for their role, such as your name and matric number when verifying you, and your quest submissions when reviewing them.",
  "Tutorial videos play from YouTube's privacy-enhanced domain (youtube-nocookie.com) or another approved provider, which receives the request when you press play.",
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-4 py-10 sm:py-14">
      <header className="space-y-2">
        <p className="text-sm font-medium text-primary">BLUEPRINT</p>
        <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
        <p className="text-sm text-muted-foreground">
          What BLUEPRINT stores about you, who can see it, and how to ask about it.
        </p>
      </header>

      <section aria-labelledby="stored" className="space-y-4">
        <h2 id="stored" className="text-lg font-semibold">What we store</h2>
        <ul className="space-y-4">
          {STORED.map((item) => (
            <li key={item.title} className="space-y-1">
              <h3 className="text-sm font-medium">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="seen" className="space-y-3">
        <h2 id="seen" className="text-lg font-semibold">Who can see it</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          {SEEN_BY.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="where" className="space-y-2">
        <h2 id="where" className="text-lg font-semibold">Where it is kept</h2>
        <p className="text-sm text-muted-foreground">
          BLUEPRINT runs on Vercel, and its database and file storage are provided by Supabase.
        </p>
        <p className="text-sm text-muted-foreground">
          When a tutor asks for AI study aids from a PDF they uploaded, that PDF is sent to Google Gemini to draft practice
          questions and flashcards. Only the tutor&apos;s course material is sent: no student&apos;s name, matric number,
          email address, answers or progress is ever sent. Drafts are seen only by the people who manage the material until
          they approve them.
        </p>
      </section>

      <section aria-labelledby="retention" className="space-y-2" data-testid="privacy-placeholder">
        <h2 id="retention" className="text-lg font-semibold">How long we keep it</h2>
        <p className="text-sm text-muted-foreground">
          [To be completed by the department: how long each kind of record is kept, and how to ask for your
          account to be deleted.]
        </p>
      </section>

      <section aria-labelledby="contact" className="space-y-2">
        <h2 id="contact" className="text-lg font-semibold">Questions and requests</h2>
        <p className="text-sm text-muted-foreground">
          Signed in? Use{" "}
          <Link href="/settings/report" className="font-medium text-primary hover:underline">
            Report a problem
          </Link>{" "}
          to ask a question. [To be completed by the department: a contact for privacy requests.]
        </p>
      </section>

      <p className="text-sm">
        <Link href="/login" className="font-medium text-primary hover:underline">Back to sign in</Link>
      </p>
    </main>
  );
}
