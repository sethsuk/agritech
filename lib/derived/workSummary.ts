import type { WorkReport } from "@/lib/client/queries";
import { addDays } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";

export interface WorkSummary {
  /** Zone-side × day slots up to today, and how many were watered. */
  wateringSlots: number;
  wateredSlots: number;
  /** Zone sides with at least one past day of the period not watered. */
  notWateredZones: string[];
  sprays: number;
  records: number;
  recordTrees: number;
  /** Everything done in the period: tree records + waterings + live sprays. */
  done: number;
  /** Outstanding now (not as of the period): problem to-dos + care-plan steps. */
  pending: number;
  overdue: number;
  problemTodos: number;
  planTodos: number;
  /** Who did what, most work first. */
  byWorker: { name: string; records: number; watering: number; sprays: number; total: number }[];
}

/**
 * Farm-wide (or one zone side's) totals of the daily work report, for the summary card at the
 * top of /work and the dashboard's "today's work" tile (farm request, Dec 2026: "a dashboard
 * that sums up the day's work done and work outstanding"). Pure: built from the report alone.
 */
export function summarizeWork(report: WorkReport, zone: string | null = null): WorkSummary {
  const inZone = <T extends { zone: string; side: string }>(rows: T[]) =>
    zone ? rows.filter((r) => zoneKey(r.zone, r.side) === zone) : rows;
  const zones = inZone(report.zones).map((z) => zoneKey(z.zone, z.side));
  const watering = inZone(report.watering);
  const sprays = inZone(report.sprays).filter((s) => !s.voided_at);
  const logs = inZone(report.logs);
  const caseTodos = inZone(report.caseTodos);
  const careTodos = inZone(report.careTodos);

  const pastDays: string[] = [];
  for (let d = report.from; d <= report.to && d <= report.today; d = addDays(d, 1)) pastDays.push(d);
  const watered = new Set(watering.map((w) => `${zoneKey(w.zone, w.side)}|${w.day}`));
  const notWateredZones = zones.filter((z) => pastDays.some((d) => !watered.has(`${z}|${d}`)));
  const wateredSlots = zones.reduce((n, z) => n + pastDays.filter((d) => watered.has(`${z}|${d}`)).length, 0);

  const people = new Map<string, WorkSummary["byWorker"][number]>();
  const person = (name: string | null) => {
    const k = name ?? "—";
    if (!people.has(k)) people.set(k, { name: k, records: 0, watering: 0, sprays: 0, total: 0 });
    return people.get(k)!;
  };
  for (const l of logs) { const p = person(l.worker_name); p.records++; p.total++; }
  for (const w of watering) { const p = person(w.worker_name); p.watering++; p.total++; }
  for (const s of sprays) { const p = person(s.worker_name); p.sprays++; p.total++; }

  const problemTodos = caseTodos.length;
  const planTodos = careTodos.length;
  return {
    wateringSlots: zones.length * pastDays.length,
    wateredSlots,
    notWateredZones,
    sprays: sprays.length,
    records: logs.length,
    recordTrees: new Set(logs.map((l) => l.tree_id)).size,
    done: logs.length + watering.length + sprays.length,
    pending: problemTodos + planTodos,
    overdue: caseTodos.filter((c) => c.overdue).length + careTodos.filter((c) => c.overdue).length,
    problemTodos,
    planTodos,
    byWorker: [...people.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}
