"use client";

import { useEffect } from "react";
import { LAST_VISIT_COOKIE, visitWindow } from "@/features/home/core";

/** Records this visit so the next one can show "what changed since your last visit". */
export function RememberVisit() {
  useEffect(() => {
    const current = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${LAST_VISIT_COOKIE}=`))
      ?.slice(LAST_VISIT_COOKIE.length + 1);
    const { next } = visitWindow(current);
    if (next !== current) {
      document.cookie = `${LAST_VISIT_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 90}; samesite=lax`;
    }
  }, []);
  return null;
}
