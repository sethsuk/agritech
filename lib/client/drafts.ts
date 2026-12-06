/**
 * Unsaved task-form entries ("drafts"), kept in localStorage so they survive Back, a
 * reload, the phone killing the tab, closing the browser or a reboot.
 *
 * Keys carry the signed-in person's id (`app_user`, set at sign-in by LanguageContext), so a
 * draft is only ever restored to whoever started it. Sign-out clears every draft; sign-in
 * clears other people's. A draft also keeps the form's signed token: start-log renews it
 * with the ORIGINAL form-open time and submission id (≤ 12 h old), so restored entries
 * don't look "filled in too fast" and a submission that already went through isn't
 * duplicated. Older drafts are dropped — their token can't be renewed anyway.
 */
export type Draft = { formData: Record<string, unknown>; photoUrl: string | null; logToken?: string };
type Stored = Draft & { savedAt: number };

const PREFIX = "draft:";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function currentUser(): string {
  try { return localStorage.getItem("app_user") ?? "anon"; } catch { return "anon"; }
}

/** Per person, tree and task (and problem case + step for treatments and checks). */
export function draftKey(treeId: string, taskDefId: string, caseId: string | null, stepId: string | null): string {
  if (typeof window === "undefined") return "";
  return `${PREFIX}${currentUser()}:${treeId}:${taskDefId}${caseId ? `:${caseId}:${stepId ?? "extra"}` : ""}`;
}

export function readDraft(key: string): Draft | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Stored;
    if (!d.savedAt || Date.now() - d.savedAt > MAX_AGE_MS) { localStorage.removeItem(key); return null; }
    return d;
  } catch { return null; }
}

export function writeDraft(key: string, draft: Draft) {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify({ ...draft, savedAt: Date.now() } satisfies Stored)); } catch { /* storage full/blocked — drafts are a convenience */ }
}

export function removeDraft(key: string) {
  if (!key) return;
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

/** Remove drafts — everyone's, or everyone's except `keepUserId`'s. */
export function clearDrafts(keepUserId?: string) {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(PREFIX) && !(keepUserId && k.startsWith(`${PREFIX}${keepUserId}:`))) localStorage.removeItem(k);
    }
    // Drafts from before they moved to localStorage.
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch { /* storage blocked */ }
}
