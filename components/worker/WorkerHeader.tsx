"use client";

import Link from "next/link";
import { useSignOut } from "@/lib/client/useSignOut";
import { AppLogo } from "@/components/AppLogo";
import { LanguageToggle } from "@/components/LanguageToggle";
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
   * Show the language switcher on a second row. Opt-in because three 60px pills
   * plus a back button, title and logout cannot share one row at 375px.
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

  const handleLogout = useSignOut();
  const me = useSignedInName();
  const staff = useSignedInIsStaff();

  if (props.variant === "home") {
    return (
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface px-4 py-3">
        {(() => {
          const identity = (
            <>
              <AppLogo className="h-7 w-7" />
              <div className="min-w-0">
                <div className="truncate text-base font-bold text-primary-ink">{t(dict.appName, lang)}</div>
                {me && (
                  <div className="truncate text-sm text-muted" data-testid="signed-in-as" aria-label={tr("signedInAs", lang, { name: me })}>
                    👤 {me}
                  </div>
                )}
              </div>
            </>
          );
          // A supervisor/owner doing field work: the app name + their name lead back to the
          // supervisor dashboard (owner request), as on most apps' logo. Workers: plain text.
          return staff ? (
            <Link
              href="/dashboard"
              className="-mx-2 flex min-h-15 min-w-0 items-center gap-2 rounded-lg px-2 active:bg-surface-alt"
              aria-label={t(dict.supervisorDashboardLink, lang)}
              data-testid="header-dashboard-link"
            >
              {identity}
            </Link>
          ) : (
            <div className="flex min-w-0 items-center gap-2">{identity}</div>
          );
        })()}
        <div className="flex items-center gap-2">
          <LanguageToggle size="worker" />
          <button
            onClick={handleLogout}
            className="flex h-15 w-15 items-center justify-center rounded-full text-muted active:bg-surface-alt"
            aria-label={t(dict.logout, lang)}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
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
        {!props.hideLogout && <button
          onClick={handleLogout}
          className="flex h-15 w-15 flex-shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-alt"
          aria-label={t(dict.logout, lang)}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>}
      </div>

      {props.showLanguageToggle && (
        <div className="mt-2 flex justify-center border-t border-line pt-2">
          <LanguageToggle size="worker" />
        </div>
      )}
    </header>
  );
}
