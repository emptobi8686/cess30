"use client";

import { cohortLabel, type ShellAcademic } from "./cohort-label";

import Image from "next/image";
import Link from "next/link";
import {
  BellRing,
  Briefcase,
  CalendarDays,
  ChevronDown,
  Flag,
  Home as HomeIcon,
  LogOut,
  PlayCircle,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserRound,
} from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { siteConfig } from "@/config/site";
import { signOut } from "@/app/actions/auth";
import { cn } from "cn";
import { NotificationsMenu } from "@/components/shared/notifications/notifications-menu";
import { BottomNav, NavLink, type ShellNavItem } from "@/components/shared/shell-nav";
import {
  STUDENT_SECTIONS,
  sectionForPage,
  sectionTabs,
  studentPageForPath,
  type StudentSection,
} from "@/components/shared/student-nav";
import { createClient } from "@/lib/supabase/client";
import { workspaceHref } from "@/components/shared/admin-nav";

const SECTION_ICONS: Record<StudentSection, ShellNavItem["icon"]> = {
  Home: HomeIcon,
  Timetable: CalendarDays,
  Learn: PlayCircle,
  Progress: TrendingUp,
  Updates: BellRing,
};

function sectionItems(unread: number): ShellNavItem[] {
  return STUDENT_SECTIONS.map(({ label, href }) => ({
    label,
    href,
    icon: SECTION_ICONS[label],
    badge: label === "Updates" ? unread : undefined,
  }));
}

/** The page label for a student path ("/quests/x" → "Quests"), for loading screens. */
export function studentLabelFor(pathname: string): string {
  return studentPageForPath(pathname);
}

function SidebarNav({ section, unread, academic }: { section: StudentSection | null; unread: number; academic?: ShellAcademic }) {
  const cohort = cohortLabel(academic);
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 self-start overflow-y-auto overscroll-contain border-r border-border/80 bg-card/80 p-5 lg:block">
      <div className="flex items-center gap-3 border-b border-border/80 pb-5">
        <div className="relative h-11 w-11 overflow-hidden rounded-full border border-primary/20 bg-white shadow-sm">
          <Image src="/images/blueprint-logo.png" alt="BLUEPRINT logo" width={44} height={44} className="object-cover" priority />
        </div>
        <div>
          <p className="text-lg font-semibold text-foreground">{siteConfig.name}</p>
          <p className="text-xs text-muted-foreground">Your Civil Engineering companion</p>
        </div>
      </div>

      <nav aria-label="Main" className="mt-6 space-y-1">
        {sectionItems(unread).map((item) => (
          <NavLink key={item.label} item={item} active={item.label === section} />
        ))}
      </nav>

      <div className="mt-8 rounded-xl border border-dashed border-border bg-muted/30 p-4">
        <p className="text-xs font-medium text-muted-foreground">Your cohort</p>
        {cohort ? <p className="mt-2 text-base font-semibold text-foreground">{cohort}</p> : null}
        <p className="mt-1 text-sm text-muted-foreground">Civil Engineering</p>
      </div>
    </aside>
  );
}

/** Tabs inside a destination that groups several pages (Progress, Updates). */
function SectionTabs({ section, page }: { section: StudentSection | null; page: string }) {
  const tabs = sectionTabs(section);
  if (tabs.length === 0) return null;
  return (
    <nav aria-label={`${section} sections`} className="-mb-px flex gap-1 overflow-x-auto px-4 sm:px-6 lg:px-8">
      {tabs.map((tab) => {
        const active = tab.page === page;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-(--duration-fast)",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Where this user's workspace starts, or null. Navigation only: every write is checked by the database. */
function useWorkspaceHref(): string | null {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void createClient()
      .rpc("my_capabilities")
      .then(({ data }) => {
        if (active) setHref(Array.isArray(data) ? workspaceHref(data as Array<{ capability: string }>) : null);
      });
    return () => {
      active = false;
    };
  }, []);
  return href;
}

function ProfileMenu({
  displayName,
  avatarUrl,
}: {
  displayName?: string;
  avatarUrl?: string | null;
}) {
  const [isPending, startTransition] = useTransition();
  const workspace = useWorkspaceHref();

  function handleSignOut() {
    startTransition(async () => {
      await signOut();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="ghost" aria-label={`Account menu for ${displayName ?? "Student"}`} className="flex items-center gap-2 px-2 py-1.5 hover:bg-muted" />}
      >
          {avatarUrl ? (
            <Image
              src={avatarUrl}
              alt=""
              className="h-8 w-8 rounded-full object-cover border border-border/60"
              width={32}
              height={32}
              priority
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <UserRound className="h-4 w-4" />
            </div>
          )}
          <div className="hidden text-left sm:block">
            <p className="text-sm font-medium text-foreground">{displayName ?? "Student"}</p>
          </div>
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60" align="end" sideOffset={8}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Account</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuItem className="gap-2" render={<Link href="/settings/profile" />}>
          <UserRound className="h-4 w-4" aria-hidden />
          Profile and level
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" render={<Link href="/settings/notifications" />}>
          <BellRing className="h-4 w-4" aria-hidden />
          Notification settings
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" render={<Link href="/settings" />}>
          <Settings className="h-4 w-4" aria-hidden />
          Settings and install app
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" render={<Link href="/settings/report" />}>
          <Flag className="h-4 w-4" aria-hidden />
          Report a problem
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" render={<Link href="/privacy" />}>
          <ShieldCheck className="h-4 w-4" aria-hidden />
          Privacy
        </DropdownMenuItem>
        {workspace ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" render={<Link href={workspace} />}>
              <Briefcase className="h-4 w-4" aria-hidden />
              Workspace
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleSignOut}
          disabled={isPending}
          variant="destructive"
          className="gap-2"
        >
          <LogOut className="h-4 w-4" />
          {isPending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DashboardShell({
  children,
  currentLabel,
  displayName,
  avatarUrl,
  academic,
}: {
  children: React.ReactNode;
  /** The page's own label (e.g. "Quests"); the shell maps it to its destination. */
  currentLabel: string;
  displayName?: string;
  avatarUrl?: string | null;
  /** Level and session for the sidebar cohort card; omitted pages show the department only. */
  academic?: ShellAcademic;
}) {
  const [unread, setUnread] = useState(0);
  const section = sectionForPage(currentLabel);
  const title = section ?? currentLabel;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1600px]">
        <SidebarNav section={section} unread={unread} academic={academic} />

        <main className="flex min-h-screen min-w-0 flex-1 flex-col">
          <header className="header-elevate sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-sm">
            <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full border border-primary/20 bg-white lg:hidden">
                  <Image src="/images/blueprint-logo.png" alt="" width={32} height={32} className="object-cover" />
                </div>
                <h1 className="truncate text-lg font-semibold text-foreground md:text-xl">{title}</h1>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
                <NotificationsMenu onUnreadCountChange={setUnread} />
                <ProfileMenu displayName={displayName} avatarUrl={avatarUrl} />
              </div>
            </div>
            <SectionTabs section={section} page={currentLabel} />
          </header>

          <div
            key={currentLabel}
            id="main-content"
            tabIndex={-1}
            className="w-full max-w-(--container-content) flex-1 animate-page-enter focus:outline-none px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pb-8"
          >
            {children}
          </div>
        </main>
        <BottomNav items={sectionItems(unread)} currentLabel={section ?? ""} />
      </div>
    </div>
  );
}
