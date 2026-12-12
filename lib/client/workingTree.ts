/**
 * The tree the worker is working on in this tab, and whether they opened it from /today.
 *
 * Farm report (Dec 2026): AL4-14 had several problems. After treating the first, workers
 * went back to /today and couldn't find the tree again — its other to-dos were spread through
 * a list of ~100 trees. So /today pins this tree to the top while it still has work, and the
 * tree page's Back returns to /today when that's where the worker came from.
 *
 * Per tab (sessionStorage) and cleared on sign-out: farm phones are shared.
 */
export interface WorkingTree {
  treeId: string;
  fromToday: boolean;
}

const KEY = "working_tree";

export function setWorkingTree(tree: WorkingTree) {
  try { sessionStorage.setItem(KEY, JSON.stringify(tree)); } catch { /* storage blocked */ }
}

export function getWorkingTree(): WorkingTree | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as WorkingTree | null;
    return v && typeof v.treeId === "string" ? v : null;
  } catch {
    return null;
  }
}

/** The tree page calls this on open: a tree reached any other way than /today is "from scan". */
export function noteTreeOpened(treeId: string) {
  if (getWorkingTree()?.treeId !== treeId) setWorkingTree({ treeId, fromToday: false });
}

export function clearWorkingTree() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
