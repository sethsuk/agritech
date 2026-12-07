import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import { actionableTodos } from "@/lib/derived/todos";
import { todayBkk } from "@/lib/time";
import type { CareTodo, CaseTodo, ProblemCaseState, TodayPlanTree, ZoneTodo } from "@/types/database";

/** Most trees listed in "care plan steps" (a whole harvested zone can be on a plan at once). */
const PLAN_TREES_SHOWN = 30;

export type TodayCaseTodo = CaseTodo & {
  problem: Pick<ProblemCaseState, "name_th" | "name_my" | "name_en" | "icon" | "severity">;
  assignedToMe: boolean;
  /** In one of the worker's assigned zones (workers.assigned_zones) — listed before others. */
  ownZone: boolean;
};

/**
 * GET /api/worker/today — the worker's home list:
 *   watering   today's zone watering, one row per zone side (done by anyone counts)
 *   todos      problem-case steps due today or overdue, farm-wide (any worker may do them),
 *              collapsed to what actually needs a visit (lib/derived/todos.ts)
 *   planTrees  care-plan steps (030) whose window has started and aren't done, one row per
 *              tree (most urgent step + how many more), overdue / own zones first; a worker
 *              doesn't see staff-only steps. Capped at PLAN_TREES_SHOWN (`planTreesTotal`).
 * To-dos a manager assigned to this worker are marked `assignedToMe`; the page lists them first,
 * then the worker's own zones (`ownZone`), then everything else — each group overdue first.
 */
export async function GET() {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId, role } = gate;
  const today = todayBkk();

  let planQuery = admin.from("care_todos").select("*").eq("visible", true).eq("done", false);
  // A worker doesn't see supervisor steps, nor a "gone" waiting for the supervisor to confirm.
  if (role === "worker") planQuery = planQuery.eq("staff_only", false).eq("awaiting_confirmation", false);
  const [{ data: watering }, { data: due }, { data: assigned }, { data: worker }, { data: planDue }] = await Promise.all([
    admin.from("zone_todos").select("*").order("zone").order("side").returns<ZoneTodo[]>(),
    admin.from("case_todos").select("*").eq("done", false).lte("due_date", today)
      .order("due_date").limit(1000).returns<CaseTodo[]>(),
    admin.from("todo_assignments").select("todo_key").eq("worker_id", userId).returns<{ todo_key: string }[]>(),
    admin.from("workers").select("assigned_zones").eq("worker_id", userId).maybeSingle<{ assigned_zones: string[] }>(),
    planQuery.order("overdue", { ascending: false }).order("end_date").order("sort_order").limit(1000).returns<CareTodo[]>(),
  ]);
  const zones = new Set(worker?.assigned_zones ?? []);
  const ownZone = (zone: string) => zones.has(zone);
  const rank = (t: { assignedToMe: boolean; ownZone: boolean }) => (t.assignedToMe ? 0 : t.ownZone ? 1 : 2);

  const todos = actionableTodos(due ?? []);
  const caseIds = [...new Set(todos.map((t) => t.case_id))];
  const { data: cases } = caseIds.length
    ? await admin.from("problem_case_state").select("case_id, name_th, name_my, name_en, icon, severity")
        .in("case_id", caseIds)
        .returns<Pick<ProblemCaseState, "case_id" | "name_th" | "name_my" | "name_en" | "icon" | "severity">[]>()
    : { data: [] };
  const caseById = new Map((cases ?? []).map((c) => [c.case_id, c]));
  const mine = new Set((assigned ?? []).map((a) => a.todo_key));

  // actionableTodos already orders overdue → due date; a stable sort keeps that within a group.
  const result: TodayCaseTodo[] = todos.flatMap((t) => {
    const c = caseById.get(t.case_id);
    return c ? [{ ...t, problem: c, assignedToMe: mine.has(t.todo_key), ownZone: ownZone(t.zone) }] : [];
  }).sort((a, b) => rank(a) - rank(b));

  // One row per tree: rows arrive most urgent first, so the first seen is the tree's top step.
  const byTree = new Map<string, TodayPlanTree>();
  for (const td of planDue ?? []) {
    const row = byTree.get(td.tree_id);
    if (row) row.more++;
    else byTree.set(td.tree_id, { tree_id: td.tree_id, zone: td.zone, top: td, more: 0, overdue: td.overdue, ownZone: ownZone(td.zone) });
  }
  const planTrees = [...byTree.values()]
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.ownZone) - Number(a.ownZone)
      || a.top.end_date.localeCompare(b.top.end_date) || a.tree_id.localeCompare(b.tree_id));

  return NextResponse.json({
    today,
    /** A supervisor/owner doing field work: /today shows a link back to their dashboard. */
    staff: role !== "worker",
    watering: (watering ?? [])
      .map((w) => ({
        ...w, assignedToMe: mine.has(w.todo_key), ownZone: ownZone(w.zone),
        /** Today's watering can be undone by whoever logged it, or a supervisor (zone-routines DELETE). */
        canUndo: w.done && (w.done_by === userId || role !== "worker"),
      }))
      .sort((a, b) => rank(a) - rank(b)),
    todos: result,
    planTrees: planTrees.slice(0, PLAN_TREES_SHOWN),
    planTreesTotal: planTrees.length,
  });
}
