/**
 * The scan that brought the worker to a tree: what was scanned or typed, and when.
 *
 * Stored per browser tab, and tied to ONE tree: the task form only uses it when the form
 * is for that same tree. It used to be two loose keys (qr_value / qr_scanned_at) read by
 * whichever tree the form was on, so pressing Back to an earlier tree submitted the other
 * tree's QR value, a tier-1 "qr_mismatch" fraud alert against an honest worker. With no
 * matching scan, the form sends the bare tree ID, which presence.ts treats as a reviewable
 * manual entry.
 */
export interface ScanContext {
  treeId: string;
  /** The QR payload as scanned, or the canonical tree ID when it was typed / picked. */
  qrValue: string;
  scannedAt: string;
}

const KEY = "scan";
export const RECENT_TREES_KEY = "recent_trees";

export function setScan(scan: ScanContext) {
  try { sessionStorage.setItem(KEY, JSON.stringify(scan)); } catch { /* storage blocked */ }
}

/** The stored scan, only if it was for `treeId`. */
export function scanFor(treeId: string): ScanContext | null {
  try {
    const scan = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as ScanContext | null;
    return scan && scan.treeId === treeId ? scan : null;
  } catch {
    return null;
  }
}

export function clearScan() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
