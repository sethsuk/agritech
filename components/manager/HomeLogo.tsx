"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/LanguageContext";
import { AppLogo } from "@/components/AppLogo";

/** The supervisor header's logo: the app's durian icon, linking to the overview like most apps' logos. */
export function HomeLogo() {
  const { tr } = useT();
  return (
    <Link
      href="/dashboard"
      aria-label={tr("navOverview")}
      className="-mx-1 flex min-h-11 flex-shrink-0 items-center gap-2 rounded-lg px-1 text-lg font-bold text-primary-ink hover:bg-surface-alt"
    >
      <AppLogo />
      {/* Wordmark is hidden on phones: the header has to fit "My work", the language toggle and logout. */}
      <span className="hidden sm:inline">{tr("loginTitle")}</span>
    </Link>
  );
}
