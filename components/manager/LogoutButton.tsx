"use client";

import { useSignOut } from "@/lib/client/useSignOut";
import { useLang } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { dict } from "@/lib/i18n/dictionary";

export function LogoutButton() {
  const { lang } = useLang();
  const handleLogout = useSignOut();

  // A door icon on phones (like the worker header) so "My work" fits beside the language
  // toggle at 375 px; the word on desktop.
  return (
    <button
      onClick={handleLogout}
      aria-label={t(dict.logout, lang)}
      className="inline-flex min-h-11 min-w-11 flex-shrink-0 items-center justify-center whitespace-nowrap rounded-full text-sm text-muted transition hover:text-body sm:min-h-0 sm:min-w-0"
    >
      <svg aria-hidden xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 sm:hidden">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <polyline points="16 17 21 12 16 7" />
        <line x1="21" y1="12" x2="9" y2="12" />
      </svg>
      <span className="hidden sm:inline">{t(dict.logout, lang)}</span>
    </button>
  );
}
