import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import { inScope } from "@/lib/auth/scope";
import { actionableTodos } from "@/lib/derived/todos";
import { todayBkk } from "@/lib/time";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { withNoProduct } from "@/lib/server/stepProducts";
import type { GrowthNudgeTree, CaseTodo, ProblemCaseState, TodayPlanTree, ZoneTodo } from "@/types/database";

/** Most trees listed in "care plan steps" (a whole harvested zone can be on a plan at once). */
const PLAN_TREES_SHOWN = 30;
const GROWTH_TREES_SHOWN = 30;

export type TodayCaseTodo = CaseTodo & {
  problem: Pick<ProblemCaseState, "name_th" | "name_my" | "name_en" | "icon" | "severity">;
  /** In one of my zones (a supervisor's zone sides, or workers.assigned_zones) — listed first. */
  ownZone: boolean;
};

/**
 * GET /api/worker/today — the worker's home list:
 *   watering   today's zone watering, one row per zone side (done by anyone counts)
 *   todos      problem-case steps due today or overdue, farm-wide (any worker may do them),
 *              collapsed to what actually needs a visit (lib/derived/todos.ts)
 *   planTrees  care-plan steps (030) whose window has started and aren't done, one row per
 *              tree (most urgent step + how many more), overdue / own zones first; a worker
 *              doesn't see staff-only steps. Built in SQL (today_plan_trees); the first
 *              PLAN_TREES_SHOWN rows plus the true total (`planTreesTotal`).
 * Since Dec 2026 this is a supervisor's list (workers only report problems; supervisors
 * direct the work in person — problems are no longer assigned to workers). A zone's watering
 * assigned to me is still marked `assignedToMe`. My zones (`ownZone`: a supervisor's zone
 * sides) come first, then everything else — each group overdue first.
 */
export async function GET() {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId, role, scope } = gate;
  const today = todayBkk();

  const { data: worker, error: workerErr } = await admin.from("workers").select("assigned_zones")
    .eq("worker_id", userId).maybeSingle<{ assigned_zones: string[] }>();
  const [watering, dueQ, assignedQ, planQ, growthQ, stagesQ] = await Promise.all([
    admin.from("zone_todos").select("*").order("zone").order("side").returns<ZoneTodo[]>(),
    fetchAll<CaseTodo>((from, to) => admin.from("case_todos").select("*").eq("done", false).lte("due_date", today)
      .order("due_date").order("todo_key").range(from, to).returns<CaseTodo[]>()),
    admin.from("todo_assignments").select("todo_key").eq("worker_id", userId).returns<{ todo_key: string }[]>(),
    // One row per tree, built in SQL (030 today_plan_trees) so it never truncates at the
    // 1000-row cap; a worker doesn't see supervisor steps nor a "gone" awaiting confirmation.
    admin.rpc("today_plan_trees", { p_staff: role !== "worker", p_zones: worker?.assigned_zones ?? [], p_limit: PLAN_TREES_SHOWN }),
    // "Go and check" (041): trees/ribbon groups whose likely stage is past the last one
    // recorded — one row per tree, built in SQL like today_plan_trees. Never overdue.
    admin.rpc("growth_nudges", { p_zones: worker?.assigned_zones ?? [], p_limit: GROWTH_TREES_SHOWN }),
    admin.from("growth_stages").select("stage_id, icon, name_th, name_my, name_en").eq("active", true).order("sort"),
  ]);
  // A failed query must not look like "nothing to do" — the page shows its retry state.
  const failed = workerErr ?? watering.error ?? dueQ.error ?? assignedQ.error ?? planQ.error
    ?? growthQ.error ?? stagesQ.error;
  if (failed) {
    console.error("today load failed:", failed);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  const due = dueQ.data;
  const assigned = assignedQ.data;
  const zones = new Set(worker?.assigned_zones ?? []);
  const sides = new Set(scope ?? []);
  const ownZone = (zone: string, side?: string) => zones.has(zone) || (side !== undefined && sides.has(zone + side));
  const rank = (t: { assignedToMe?: boolean; ownZone: boolean }) => (t.assignedToMe ? 0 : t.ownZone ? 1 : 2);

  const todos = await withNoProduct(admin, actionableTodos(due ?? []));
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
    return c ? [{ ...t, problem: c, ownZone: ownZone(t.zone, t.side) }] : [];
  }).sort((a, b) => rank(a) - rank(b));

  const plan = planQ.data as unknown as { total: number; rows: TodayPlanTree[] };
  const growth = growthQ.data as unknown as { total: number; rows: GrowthNudgeTree[] };

  return NextResponse.json({
    today,
    /** A supervisor/owner doing field work: /today shows a link back to their dashboard. */
    staff: role !== "worker",
    watering: (watering.data ?? [])
      .map((w) => ({
        ...w, assignedToMe: mine.has(w.todo_key), ownZone: ownZone(w.zone, w.side),
        /** Today's watering can be undone by whoever logged it, or staff in their zones (zone-routines DELETE). */
        canUndo: w.done && (w.done_by === userId || (role !== "worker" && inScope(w, scope))),
      }))
      .sort((a, b) => rank(a) - rank(b)),
    todos: result,
    planTrees: plan.rows,
    planTreesTotal: plan.total,
    growthTrees: growth.rows,
    growthTreesTotal: growth.total,
    stages: stagesQ.data ?? [],
  });
}
