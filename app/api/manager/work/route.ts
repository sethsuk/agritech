import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { actionableTodos } from "@/lib/derived/todos";
import { loadCatalog } from "@/lib/server/taskDefs";
import { personName } from "@/lib/personName";
import { addDays, bkkDate, isRealDate, todayBkk } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";
import { withScope } from "@/lib/auth/scope";
import type { CaseTodo } from "@/types/database";
import type { WorkReport } from "@/lib/client/queries";

/** Bangkok day → the instant it starts (UTC+7, no daylight saving). */
const dayStart = (day: string) => `${day}T00:00:00+07:00`;

/** Monday of the Bangkok calendar week containing `day`. */
function mondayOf(day: string): string {
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(day, -dow);
}

/**
 * GET /api/manager/work?date=YYYY-MM-DD&span=day|week — the supervisor's "daily work"
 * report (farm request, Dec 2026: "did each zone get its work done today? what's done, what
 * isn't, and where do I see the detail?"). Per zone side, for the day or its Monday–Sunday week:
 *   watering   zone_routine_logs, one per zone side per day
 *   sprays     zone_sprays (031) — a spray that treats no case writes no task_log, so before
 *              this page no supervisor screen showed it at all ("we sprayed D and E but the
 *              report shows nothing")
 *   logs       every live tree record (effective_task_logs), for the page to group by task
 *   pending    what is still outstanding NOW (not as of the chosen day — the to-do views are
 *              current state): problem-case to-dos due or overdue (collapsed like /today)
 *              and care-plan steps whose window has started
 * Reads only; every table and view here already exists. A supervisor gets only their zones
 * (every source has zone + side; gate.scope).
 */
export async function GET(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope } = gate;
  const sc = <Q,>(q: Q) => withScope(q, scope);

  const params = new URL(request.url).searchParams;
  const today = todayBkk();
  const asked = params.get("date") ?? "";
  const date = isRealDate(asked) && asked <= today ? asked : today;
  const span = params.get("span") === "week" ? "week" : "day";
  const from = span === "week" ? mondayOf(date) : date;
  const to = span === "week" ? addDays(from, 6) : date;

  const [trees, watering, sprays, logs, caseDue, care, problemTypes, catalog] = await Promise.all([
    fetchAll<{ zone: string; side: string }>((a, b) => sc(admin.from("trees").select("zone, side")
      .eq("status", "active")).order("tree_id").range(a, b)),
    sc(admin.from("zone_routine_logs").select("routine_log_id, zone, side, day, worker_id, duration_minutes, note, created_at")
      .eq("routine", "watering").gte("day", from).lte("day", to)).order("day"),
    // "*": picks up spray_kinds (several kinds in one tank) once migration 032 is applied,
    // without failing on a database that doesn't have it yet.
    sc(admin.from("zone_sprays").select("*")
      .gte("sprayed_at", dayStart(from)).lt("sprayed_at", dayStart(addDays(to, 1)))).order("sprayed_at"),
    fetchAll<WorkReport["logs"][number]>((a, b) => sc(admin.from("effective_task_logs")
      .select("log_id, tree_id, zone, side, task_def_id, task_type, worker_id, worker_name, submitted_at, validation_status, qr_value")
      .gte("submitted_at", dayStart(from)).lt("submitted_at", dayStart(addDays(to, 1))))
      .order("submitted_at").order("log_id").range(a, b)),
    fetchAll<CaseTodo>((a, b) => sc(admin.from("case_todos").select("*").eq("done", false).lte("due_date", today))
      .order("due_date").order("todo_key").range(a, b)),
    fetchAll<WorkReport["careTodos"][number]>((a, b) => sc(admin.from("care_todos")
      .select("todo_key, plan_id, tree_id, zone, side, step_id, title_th, title_my, title_en, end_date, overdue, staff_only")
      .eq("visible", true).eq("done", false)).order("end_date").order("todo_key").range(a, b)),
    admin.from("problem_types").select("problem_type_id, name_th, name_my, name_en, icon"),
    loadCatalog(admin),
  ]);
  const failed = trees.error ?? watering.error ?? sprays.error ?? logs.error ?? caseDue.error ?? care.error ?? problemTypes.error;
  if (failed) {
    console.error("work report failed:", failed);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // Names of whoever watered or sprayed (the logs view already carries worker_name).
  const workerIds = [...new Set([...(watering.data ?? []), ...(sprays.data ?? [])].map((r) => r.worker_id))];
  const { data: users } = workerIds.length
    ? await admin.from("users").select("id, display_name, display_name_en").in("id", workerIds)
    : { data: [] };
  const nameOf = new Map((users ?? []).map((u) => [u.id as string, personName(u as { display_name: string; display_name_en: string | null })]));

  const zoneTrees = new Map<string, { zone: string; side: string; trees: number }>();
  for (const t of trees.data) {
    const k = zoneKey(t.zone, t.side);
    zoneTrees.set(k, { zone: t.zone, side: t.side, trees: (zoneTrees.get(k)?.trees ?? 0) + 1 });
  }
  const problemById = new Map((problemTypes.data ?? []).map((p) => [p.problem_type_id as string, p]));

  const report: WorkReport = {
    today, date, span, from, to,
    zones: [...zoneTrees.values()].sort((a, b) => zoneKey(a.zone, a.side).localeCompare(zoneKey(b.zone, b.side))),
    watering: (watering.data ?? []).map((w) => ({ ...w, worker_name: nameOf.get(w.worker_id) ?? "—" })),
    sprays: (sprays.data ?? []).map((s) => ({ ...s, worker_name: nameOf.get(s.worker_id) ?? "—", day: bkkDate(s.sprayed_at) })),
    logs: logs.data,
    caseTodos: actionableTodos(caseDue.data).map((t) => {
      const p = problemById.get(t.problem_type_id);
      return {
        todo_key: t.todo_key, case_id: t.case_id, tree_id: t.tree_id, zone: t.zone, side: t.side, kind: t.kind,
        due_date: t.due_date, overdue: t.overdue,
        problem: { name_th: p?.name_th ?? t.problem_type_id, name_my: p?.name_my ?? t.problem_type_id, name_en: p?.name_en ?? t.problem_type_id, icon: p?.icon ?? "🩺" },
      };
    }),
    careTodos: care.data,
    products: Object.fromEntries(catalog.products.map((p) => [p.product_id, { th: p.name_th, my: p.name_my, en: p.name_en }])),
  };
  return NextResponse.json(report);
}
