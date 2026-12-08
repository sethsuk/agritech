/**
 * A just-submitted problem report, kept for the "send to the LINE group" button on the tree
 * page (farm request, Dec 2026: when unsure, workers send the photos to the ทิพย์วิมาน group).
 * sessionStorage: this tab only, gone when it closes.
 */
export type ShareReport = { treeId: string; text: string; photos: string[] };

const KEY = "shareReport";

export function saveShareReport(r: ShareReport) {
  try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode: no share button */ }
}

export function readShareReport(treeId: string): ShareReport | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as ShareReport | null;
    return r && r.treeId === treeId ? r : null;
  } catch {
    return null;
  }
}

export function clearShareReport() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}
