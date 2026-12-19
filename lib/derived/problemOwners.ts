import type { ProblemCaseListRow } from "@/types/database";

/**
 * Who has each problem (036/037, owner Dec 2026: problems open to anyone were neglected, so
 * every live problem should have a worker — a supervisor assigns it or a worker takes it).
 */

/** A live problem no worker has yet: the Problems list's "Unassigned" filter. */
export function isUnassigned(c: Pick<ProblemCaseListRow, "status" | "assignee">): boolean {
  return (c.status === "open" || c.status === "ready_to_close") && !c.assignee;
}

/** dashboard_snapshot `problems` row: one zone side × one assigned worker (null = nobody). */
export interface ProblemCountRow {
  zone: string; side: string; open: number; ready: number; overdue: number;
  worker_id: string | null; worker_name: string | null;
}

/** Live problems with nobody assigned, over the given rows (already zone-filtered). */
export function unassignedCount(rows: ProblemCountRow[]): number {
  return rows.filter((r) => r.worker_id === null).reduce((n, r) => n + r.open + r.ready, 0);
}

export interface WorkerBehind { workerId: string; name: string; overdue: number }

/**
 * Workers with overdue problems, most first (then by name): the dashboard's "who is
 * behind" card. Unassigned overdue problems are not here — they're `unassignedOverdue`.
 */
export function workersBehind(rows: ProblemCountRow[]): WorkerBehind[] {
  const by = new Map<string, WorkerBehind>();
  for (const r of rows) {
    if (r.worker_id === null || r.overdue === 0) continue;
    const w = by.get(r.worker_id) ?? { workerId: r.worker_id, name: r.worker_name ?? "—", overdue: 0 };
    w.overdue += r.overdue;
    by.set(r.worker_id, w);
  }
  return [...by.values()].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
}

/** Overdue problems nobody has. */
export function unassignedOverdue(rows: ProblemCountRow[]): number {
  return rows.filter((r) => r.worker_id === null).reduce((n, r) => n + r.overdue, 0);
}
