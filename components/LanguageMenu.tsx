"use client";

import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { dict } from "@/lib/i18n/dictionary";
import { LANGS } from "@/components/LanguageToggle";

/**
 * One "🌐 ไทย ▾" button that opens the three languages — the supervisor header on phones,
 * where the three-pill LanguageToggle left no room for the labelled "My work" link
 * (Dec 2026). Supervisors set their language once, so the extra tap is cheap. Workers keep
 * the pills: they need the one-tap switch.
 */
export function LanguageMenu() {
  const { lang, setLang } = useLang();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = LANGS.find((l) => l.code === lang) ?? LANGS[0];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t(dict.languageMenuLabel, lang)}: ${current.label}`}
        className="flex min-h-11 items-center gap-1 whitespace-nowrap rounded-full bg-surface-alt px-3 text-xs font-semibold text-body"
      >
        <span aria-hidden>🌐</span>{current.label}<span aria-hidden className="text-muted">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-32 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              role="menuitemradio"
              aria-checked={l.code === lang}
              onClick={() => { setLang(l.code); setOpen(false); }}
              className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 text-sm font-semibold ${
                l.code === lang ? "bg-primary-tint text-primary-ink" : "text-body active:bg-surface-alt"
              }`}
            >
              {l.label}{l.code === lang && <span aria-hidden>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
