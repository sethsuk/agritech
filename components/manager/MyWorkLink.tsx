"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";

/**
 * Supervisors do field work too: one tap from their screens to the worker home (/today).
 * Labelled on phones as well, with an icon the bottom bar doesn't use — it was a bare 👷,
 * which supervisors took for the Workers tab (farm, Dec 2026).
 */
export function MyWorkLink() {
  const { tr } = useT();
  return (
    <Link
      href="/today"
      className="flex min-h-11 flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-primary px-2.5 text-sm font-semibold text-primary-ink hover:bg-primary-tint sm:min-h-0 sm:px-3 sm:py-1"
    >
      <span aria-hidden>🧑‍🌾</span>
      <span>{tr("myWorkLink")}</span>
    </Link>
  );
}
