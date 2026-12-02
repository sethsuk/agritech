"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Lang } from "./t";
import type { DictKey } from "./dictionary";
import { tr as translate } from "./labels";

/*
 * Language is the PERSON's, not the phone's — farm phones are shared. The device-wide
 * `app_lang` is just what's on screen now. Per person:
 *   - `app_lang:<userId>` — a language this person picked themself on this phone;
 *   - otherwise, at sign-in, the language their manager set (workers.language).
 * A pick made on the login screen (no one signed in yet) is held in sessionStorage and
 * becomes the next person's own pick when they sign in.
 */
const STORAGE_KEY = "app_lang";
const USER_KEY = "app_user";
const PRE_LOGIN_KEY = "lang_picked";
const userLangKey = (id: string) => `app_lang:${id}`;
const DEFAULT_LANG: Lang = "th";
const isLang = (v: unknown): v is Lang => v === "th" || v === "my" || v === "en";

interface LanguageContextValue {
  lang: Lang;
  /** The person picked this language (the toggle): remembered as theirs. */
  setLang: (l: Lang) => void;
  /** Show this language without recording it as anyone's pick (e.g. the manager's setting). */
  applyLang: (l: Lang) => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: DEFAULT_LANG,
  setLang: () => {},
  applyLang: () => {},
});

const store = {
  get: (s: Storage, k: string) => { try { return s.getItem(k); } catch { return null; } },
  set: (s: Storage, k: string, v: string) => { try { s.setItem(k, v); } catch { /* storage blocked */ } },
  del: (s: Storage, k: string) => { try { s.removeItem(k); } catch { /* storage blocked */ } },
};

/** At sign-in: who is now using this phone. */
export function rememberUser(userId: string) { store.set(localStorage, USER_KEY, userId); }
/** At sign-out. */
export function forgetUser() { store.del(localStorage, USER_KEY); }
/** This person's own pick on this phone, if any. */
export function storedLangFor(userId: string): Lang | null {
  const v = store.get(localStorage, userLangKey(userId));
  return isLang(v) ? v : null;
}
/** A language picked on the login screen before signing in (read once). */
export function takePreLoginPick(): Lang | null {
  const v = store.get(sessionStorage, PRE_LOGIN_KEY);
  store.del(sessionStorage, PRE_LOGIN_KEY);
  return isLang(v) ? v : null;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(DEFAULT_LANG);

  useEffect(() => {
    const stored = store.get(localStorage, STORAGE_KEY);
    if (isLang(stored)) setLangState(stored);
  }, []);

  // Keep <html lang> in step, so screen readers and fonts pick the right script.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  function applyLang(l: Lang) {
    setLangState(l);
    store.set(localStorage, STORAGE_KEY, l);
  }

  function setLang(l: Lang) {
    applyLang(l);
    const user = store.get(localStorage, USER_KEY);
    if (user) store.set(localStorage, userLangKey(user), l);
    else store.set(sessionStorage, PRE_LOGIN_KEY, l);
  }

  return (
    <LanguageContext.Provider value={{ lang, setLang, applyLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang() {
  return useContext(LanguageContext);
}

/**
 * `const { lang, tr } = useT();` — the language plus a bound dictionary lookup with
 * interpolation (`tr("setRemaining", { n: 3 })`). Replaces the `tr` helper that every
 * page used to redefine for itself.
 */
export function useT() {
  const { lang } = useContext(LanguageContext);
  return {
    lang,
    tr: (key: DictKey, vars?: Record<string, string | number>) => translate(key, lang, vars),
  };
}
