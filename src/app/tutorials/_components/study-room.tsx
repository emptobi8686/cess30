"use client";

import { useState } from "react";
import { cn } from "cn";

type Panel = "read" | "study" | "about";
const TABS: Array<{ id: Panel; label: string }> = [
  { id: "read", label: "Read" },
  { id: "study", label: "Study" },
  { id: "about", label: "About" },
];

/**
 * The material page as a study room. Wide screens show three panels side by side (about, the
 * material, study tools; the about panel moves above the study tools on large laptops). Phones
 * and tablets show one panel at a time with tabs, the material first.
 */
export function StudyRoom({ about, reader, study, studyCount }: {
  about: React.ReactNode;
  reader: React.ReactNode;
  study: React.ReactNode;
  /** Shown on the Study tab so students know there is something there. */
  studyCount: number;
}) {
  const [active, setActive] = useState<Panel>("read");
  const panel = (id: Panel) => (active === id ? "block" : "hidden lg:block");

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Material sections" className="sticky top-[4.5rem] z-20 grid grid-cols-3 gap-1 rounded-2xl border bg-card/95 p-1 backdrop-blur lg:hidden">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`panel-${tab.id}`}
            onClick={() => {
              setActive(tab.id);
              // A new panel starts at its top, not wherever the last one was scrolled to.
              window.scrollTo({ top: 0 });
            }}
            className={cn(
              "rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active === tab.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {tab.label}
            {tab.id === "study" && studyCount > 0 ? <span className="ml-1.5 rounded-full bg-background/25 px-1.5 text-xs">{studyCount}</span> : null}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[16rem_minmax(0,1fr)_19rem] [&>*]:min-w-0">
        <section id="panel-about" aria-label="About this material" className={cn(panel("about"), "lg:col-start-2 lg:row-start-1 xl:col-start-1")}>
          {about}
        </section>
        <section id="panel-read" aria-label="Material" className={cn(panel("read"), "lg:col-start-1 lg:row-span-2 lg:row-start-1 xl:col-start-2")}>
          {reader}
        </section>
        <section id="panel-study" aria-label="Study tools" className={cn(panel("study"), "lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1")}>
          {study}
        </section>
      </div>
    </div>
  );
}
