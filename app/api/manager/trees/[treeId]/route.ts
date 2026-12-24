import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { treeInScope } from "@/lib/auth/scope";
import { plantedDateProblem, todayBkk } from "@/lib/time";
import { canonicalVariety } from "@/lib/i18n/varieties";
import { TREE_LOCATION_MAX_ACCURACY_M } from "@/lib/geo";
import type { CaseTodo, DbTree } from "@/types/database";
import { withNoProduct } from "@/lib/server/stepProducts";
import { personName } from "@/lib/personName";

// GET   /api/manager/trees/:treeId — tree + live status + every set (with derived
//       counts) + recent logs (corrections applied, voids removed) + open alerts + problem cases
//       (each live one with its next treatment and the products it suggests).
// PATCH /api/manager/trees/:treeId — edit variety / planted date / GPS, or retire.

export async function GET(_request: Request, ctx: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  if (!(await treeInScope(admin, treeId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [tree, summary, sets, recentLogs, openAlerts, cases, plans, planTodos, treats] = await Promise.all([
    admin.from("trees").select("*").eq("tree_id", treeId).maybeSingle(),
    admin.from("tree_summary").select("*").eq("tree_id", treeId).maybeSingle(),
    admin.from("set_state").select("*").eq("tree_id", treeId).order("bloom_date", { ascending: false }),
    admin.from("effective_task_logs")
      .select("log_id, task_def_id, task_type, worker_name, submitted_at, validation_status, validation_flags")
      .eq("tree_id", treeId)
      .order("submitted_at", { ascending: false })
      .limit(20),
    admin.from("alerts")
      .select("alert_id, tier, category, subtype, created_at")
      .eq("tree_id", treeId)
      .in("status", ["open", "reviewed"])
      .order("created_at", { ascending: false }),
    // Problem cases (024): live ones first, then the most recent closed.
    admin.from("problem_case_list")
      .select("case_id, problem_type_id, name_th, name_my, name_en, icon, status, severity, opened_at, closed_at, overdue_count, next_due")
      .eq("tree_id", treeId).neq("status", "voided")
      .order("opened_at", { ascending: false }).limit(20),
    // Open care plans (030) and their steps.
    admin.from("care_plan_state").select("*").eq("tree_id", treeId).eq("status", "open"),
    admin.from("care_todos").select("*").eq("tree_id", treeId).order("sort_order"),
    // The treatments still to do on the tree's cases, soonest first.
    admin.from("case_todos").select("*").eq("tree_id", treeId).eq("kind", "treat").eq("done", false)
      .order("due_date").order("day_offset").returns<CaseTodo[]>(),
  ]);

  if (!tree.data) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });

  // Zone sprays (031) whose row range covered this tree.
  const { data: zoneSprays } = await admin.from("zone_sprays")
    .select("spray_id, row_from, row_to, whole_zone, spray_kind, spray_kinds, problem_type_id, products, note, sprayed_at, workers(users!worker_id(display_name, display_name_en))")
    .eq("zone", tree.data.zone).eq("side", tree.data.side).is("voided_at", null)
    .lte("row_from", tree.data.row_num).gte("row_to", tree.data.row_num)
    .order("sprayed_at", { ascending: false }).limit(10);

  return NextResponse.json({
    tree: tree.data,
    summary: summary.data,
    sets: sets.data ?? [],
    recentLogs: recentLogs.data ?? [],
    openAlerts: openAlerts.data ?? [],
    cases: cases.data ?? [],
    // One per case: what to treat next and with what (farm, Dec 2026: "which medicine?").
    nextTreats: await withNoProduct(admin, (treats.data ?? []).filter((t, i, all) => all.findIndex((x) => x.case_id === t.case_id) === i)),
    plans: plans.data ?? [],
    planTodos: planTodos.data ?? [],
    // Who logged it: a note is their own words, often in their own language (farm, Dec 2026).
    zoneSprays: (zoneSprays ?? []).map(({ workers, ...z }) => ({
      ...z,
      worker_name: personName((workers as unknown as { users: { display_name: string; display_name_en: string | null } | null } | null)?.users),
    })),
  });
}

const PatchSchema = z.object({
  variety: z.string().trim().min(1).optional(),
  plantedDate: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  long: z.number().min(-180).max(180).optional(),
  accuracy: z.number().nonnegative().optional(),
  status: z.enum(["active", "retired"]).optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  if (!(await treeInScope(admin, treeId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { variety, plantedDate, lat, long, accuracy, status } = parsed.data;
  if ([variety, plantedDate, lat, long, status].every((v) => v === undefined)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (plantedDate !== undefined && plantedDateProblem(plantedDate)) {
    return NextResponse.json({ error: "invalid_date" }, { status: 400 });
  }
  if ((lat === undefined) !== (long === undefined)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  // A saved location switches the GPS check on for this tree — it must be precise, or
  // every scan of it (and its neighbours ~9 m away) would be judged against a bad spot.
  if (lat !== undefined && (accuracy === undefined || accuracy > TREE_LOCATION_MAX_ACCURACY_M)) {
    return NextResponse.json({ error: "location_imprecise" }, { status: 422 });
  }

  // Retiring a tree with live work would strand it: its problem to-dos would stay overdue on
  // every /today list (and the dashboard) while nobody can open the tree to do them. Close or
  // void its problem cases, close its sets and cancel its care plans first (trees:sync
  // refuses the same way).
  if (status === "retired") {
    const [{ count: cases }, { count: sets }, { count: plans }] = await Promise.all([
      admin.from("problem_cases").select("case_id", { count: "exact", head: true })
        .eq("tree_id", treeId).in("status", ["open", "ready_to_close"]),
      admin.from("sets").select("set_id", { count: "exact", head: true }).eq("tree_id", treeId).is("closed_at", null),
      admin.from("care_plans").select("plan_id", { count: "exact", head: true }).eq("tree_id", treeId).eq("status", "open"),
    ]);
    if ((cases ?? 0) > 0 || (sets ?? 0) > 0 || (plans ?? 0) > 0) {
      return NextResponse.json({ error: "tree_has_live_work", cases: cases ?? 0, sets: sets ?? 0, plans: plans ?? 0 }, { status: 409 });
    }
  }

  const update: Partial<DbTree> = {};
  if (variety !== undefined) update.variety = canonicalVariety(variety);
  if (plantedDate !== undefined) update.planted_date = plantedDate;
  if (lat !== undefined && long !== undefined) {
    update.lat = lat;
    update.long = long;
    update.location_set_at = new Date().toISOString(); // switches the GPS check on
    update.location_accuracy_m = accuracy ?? null;
  }
  if (status !== undefined) {
    update.status = status;
    update.retired_date = status === "retired" ? todayBkk() : null;
  }

  const { data: tree, error } = await admin
    .from("trees")
    .update(update)
    .eq("tree_id", treeId)
    .select("*")
    .maybeSingle();

  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  return NextResponse.json({ tree });
}
