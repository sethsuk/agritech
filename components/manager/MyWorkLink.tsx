"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";

/** Supervisors do field work too: one tap from their screens to the worker home (/today). */
export function MyWorkLink() {
  const { tr } = useT();
  return (
    <Link
      href="/today"
      aria-label={tr("myWorkLink")}
      className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary-ink hover:bg-surface-alt"
    >
      <span aria-hidden>👷</span>
      <span className="hidden sm:inline">{tr("myWorkLink")}</span>
    </Link>
  );
}
