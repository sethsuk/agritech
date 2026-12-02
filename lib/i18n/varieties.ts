import type { I18nString } from "@/types/database";
import { t, type Lang } from "./t";

/**
 * Durian cultivar names.
 *
 * `trees.variety` stores the romanized name as the canonical value — these entries are
 * display transliterations only. The stored value must NEVER change with the UI
 * language, or the same cultivar would be recorded as "หมอนทอง" by a Thai-speaking
 * manager and "Monthong" by an English-speaking one.
 *
 * Managers can also type a free-text variety via the "other" option; unrecognised values
 * render as-is.
 */
export const KNOWN_VARIETIES: string[] = ["Monthong", "Kanyao", "Chanee", "Puangmanee"];

/**
 * Stored when nobody has recorded the tree's variety yet (`trees.variety` is NOT NULL).
 * The field survey left some trees blank; scripts/sync-trees.ts writes this for them, and
 * it renders as "ไม่ระบุ" rather than a guessed cultivar. Picking a real variety replaces it.
 */
export const UNSPECIFIED_VARIETY = "Unspecified";

const VARIETY_NAMES: Record<string, I18nString> = {
  [UNSPECIFIED_VARIETY]: { th: "ไม่ระบุ", my: "မသတ်မှတ်ရသေး", en: "Not specified" },
  Monthong: { th: "หมอนทอง", my: "မွန်းသောင်း", en: "Monthong" },
  Kanyao: { th: "ก้านยาว", my: "ကန်ယောင်", en: "Kanyao" },
  Chanee: { th: "ชะนี", my: "ချာနီ", en: "Chanee" },
  Puangmanee: { th: "พวงมณี", my: "ပွမ်မဏီ", en: "Puangmanee" },
};

/**
 * The value to store for a typed variety: a known cultivar's name in any language (or case)
 * becomes its romanized key, so "หมอนทอง" typed into "other" is stored as "Monthong".
 * Anything else is kept as typed.
 */
export function canonicalVariety(input: string): string {
  const typed = input.trim();
  const lower = typed.toLowerCase();
  for (const [key, names] of Object.entries(VARIETY_NAMES)) {
    if (key.toLowerCase() === lower || Object.values(names).some((n) => n.toLowerCase() === lower)) return key;
  }
  return typed;
}

/** Display name for a stored variety. Custom varieties render unchanged. */
export function varietyName(variety: string, lang: Lang = "th"): string {
  const known = VARIETY_NAMES[variety];
  return known ? t(known, lang) : variety;
}
