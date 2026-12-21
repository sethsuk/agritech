"use client";

import Link from "next/link";
import { AppLogo } from "@/components/AppLogo";
import { LanguageMenu } from "@/components/LanguageMenu";
import { LogoutButton } from "@/components/manager/LogoutButton";
import { useLang } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { dict } from "@/lib/i18n/dictionary";
import { tr } from "@/lib/i18n/labels";
import { useSignedInIsStaff, useSignedInName } from "@/components/worker/SignedInContext";

type HomeProps = {
  variant: "home";
};

type BackProps = {
  variant: "back";
  title: string;
  onBack: () => void;
  /**
   * Show the language menu beside the title (the same "🌐 ไทย ▾" dropdown as the supervisor header).
   * Enabled on the tree screen so a worker who scans and finds themselves in the
   * wrong language can fix it without backing out to home.
   */
  showLanguageToggle?: boolean;
  /** Hide logout (on data-entry screens, where a mis-tap would discard the form). */
  hideLogout?: boolean;
};

type Props = HomeProps | BackProps;

export function WorkerHeader(props: Props) {
  const { lang } = useLang();

  const me = useSignedInName();
  const staff = useSignedInIsStaff();

  if (props.variant === "home") {
    // The same parts as the supervisor header (app/(manager)/layout.tsx): durian logo, the
    // "🌐 ไทย ▾" language menu, the door-icon logout — and for staff a pill like "My work" that
    // leads to the dashboard (owner, Dec 2026: one header everywhere). The name has its own
    // line so it is never cut off beside the buttons.
    return (
      <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-2">
        <div className="flex items-center gap-2">
          {staff ? (
            <Link href="/dashboard" aria-label={t(dict.supervisorDashboardLink, lang)}
              className="-mx-1 flex min-h-11 flex-shrink-0 items-center gap-2 rounded-lg px-1 text-lg font-bold text-primary-ink active:bg-surface-alt">
              <AppLogo />
              <span className="hidden sm:inline">{t(dict.appName, lang)}</span>
            </Link>
          ) : (
            <div className="flex min-h-11 flex-shrink-0 items-center gap-2 text-lg font-bold text-primary-ink">
              <AppLogo />
              <span className="hidden sm:inline">{t(dict.appName, lang)}</span>
            </div>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {staff && (
              <Link href="/dashboard" data-testid="header-dashboard-link" aria-label={t(dict.supervisorDashboardLink, lang)}
                className="flex min-h-11 min-w-0 items-center gap-1 whitespace-nowrap rounded-full border border-primary px-3 text-sm font-semibold text-primary-ink hover:bg-primary-tint">
                <span aria-hidden>📊</span>
                {/* Shrinks (…) before anything clips: Burmese "Overview" is long on a 360 px phone. */}
                <span className="truncate">{t(dict.navOverview, lang)}</span>
              </Link>
            )}
            <LanguageMenu />
            <LogoutButton />
          </div>
        </div>
        {me && (
          <div className="truncate pb-1 text-sm text-muted" data-testid="signed-in-as" aria-label={tr("signedInAs", lang, { name: me })}>
            👤 {me}
          </div>
        )}
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-3">
        <button
          onClick={props.onBack}
          className="flex h-15 w-15 flex-shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-alt"
          aria-label={t(dict.back, lang)}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{props.title}</h1>
        {props.showLanguageToggle && <LanguageMenu />}
        {!props.hideLogout && <LogoutButton />}
      </div>

    </header>
  );
}
