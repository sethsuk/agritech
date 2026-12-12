import type { CaseTodo } from "@/types/database";

type Row = CaseTodo & { problem: { severity: number | string | null } };

export interface TreeGroup<T extends Row = Row> { treeId: string; todos: T[]; overdue: boolean; severity: number | null }

/**
 * One group per tree, in the order the server ranked their first to-do (own zones, then
 * overdue, then due date); the tree being worked on first. A tree with four problems used
 * to be four rows scattered through the list.
 */
export function groupByTree<T extends Row>(todos: T[], pinned: string | null): TreeGroup<T>[] {
  const byTree = new Map<string, TreeGroup<T>>();
  for (const td of todos) {
    const g = byTree.get(td.tree_id) ?? { treeId: td.tree_id, todos: [], overdue: false, severity: null };
    g.todos.push(td);
    g.overdue ||= td.overdue;
    const sev = td.problem.severity ? Number(td.problem.severity) : null;
    if (sev !== null && (g.severity === null || sev > g.severity)) g.severity = sev;
    byTree.set(td.tree_id, g);
  }
  const groups = [...byTree.values()];
  const i = pinned ? groups.findIndex((g) => g.treeId === pinned) : -1;
  if (i > 0) groups.unshift(...groups.splice(i, 1));
  return groups;
}

