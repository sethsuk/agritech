import type { WorkReport } from "@/lib/client/queries";
import { zoneKey } from "@/lib/treeId";
import type { I18nString } from "@/types/database";

/** One thing to do on a tree: a problem's treatment or check, or a care-plan step. */
export interface BellItem {
  key: string;
  kind: "treat" | "check" | "plan";
  icon: string;
  name: I18nString;
  /** The last day to do it. */
  due: string;
}

export interface BellTree {
  tree_id: string;
  zone: string;
  side: string;
  /** Earliest last day first. */
  items: BellItem[];
}

/**
 * The work the bell shows above the alerts (farm, Dec 2026: "isn't the bell where I see what's
 * overdue?"), one entry per tree because one visit does all of a tree's work:
 *   overdue  its last day has passed — the longest overdue tree first
 *   today    its last day is today
 * Work with days left stays out until its last day ("why is there an alert on the 25th when the
 * spray is due on the 29th?"); the daily work page lists it. Pure: built from the /work report.
 */
export function bellWork(report: Pick<WorkReport, "today" | "caseTodos" | "careTodos">, zone: string | null = null): { overdue: BellTree[]; today: BellTree[] } {
  const all = [
    ...report.caseTodos.map((c) => ({
      tree_id: c.tree_id, zone: c.zone, side: c.side, overdue: c.overdue,
      item: { key: c.todo_key, kind: c.kind, icon: c.problem.icon, due: c.due_date,
        name: { th: c.problem.name_th, my: c.problem.name_my, en: c.problem.name_en } } as BellItem,
    })),
    ...report.careTodos.map((c) => ({
      tree_id: c.tree_id, zone: c.zone, side: c.side, overdue: c.overdue,
      item: { key: c.todo_key, kind: "plan", icon: "🌱", due: c.end_date,
        name: { th: c.title_th, my: c.title_my, en: c.title_en } } as BellItem,
    })),
  ].filter((r) => !zone || zoneKey(r.zone, r.side) === zone);

  const byTree = (rows: typeof all): BellTree[] => {
    const trees = new Map<string, BellTree>();
    for (const r of rows) {
      const t = trees.get(r.tree_id) ?? { tree_id: r.tree_id, zone: r.zone, side: r.side, items: [] };
      t.items.push(r.item);
      trees.set(r.tree_id, t);
    }
    for (const t of trees.values()) t.items.sort((a, b) => a.due.localeCompare(b.due));
    return [...trees.values()].sort((a, b) =>
      a.items[0].due.localeCompare(b.items[0].due) || a.tree_id.localeCompare(b.tree_id, "en", { numeric: true }));
  };
  return {
    overdue: byTree(all.filter((r) => r.overdue)),
    today: byTree(all.filter((r) => !r.overdue && r.item.due === report.today)),
  };
}
