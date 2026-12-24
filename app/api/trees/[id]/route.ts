import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import { handsOnSteps, markNoProduct } from "@/lib/server/stepProducts";
import type { GrowthStage, GrowthStageEvent, GrowthTarget, OpenSeason, CarePlanState, CareTodo, CaseTodo, DbTree, ProblemCaseState, SetState } from "@/types/database";

// GET /api/trees/:id — look up an active tree by tree_id OR qr_code, plus its OPEN sets
// with live counts (remaining fruit etc. from the set_state view). The worker's harvest
// and fruit-count forms pick from these sets, and bloom greys out ribbons in use.
// Also its live problem cases (open / waiting to close) and their plan to-dos (024), and its
// open care plans with their steps (030). `staff`: the viewer may log staff-only steps.
// `waitingReports`: problem reports here not yet sorted by a supervisor (042).
// And the bloom → harvest guide (041): the open season, what to look at (the tree before
// ribbons, then each ribbon group) with its likely stage, the stage list, and this season's
// stage history.
/** A season ends after 200 days at the latest (041 open_seasons). */
const SEASON_MAX_DAYS = 200;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  // Every role, but not a deactivated account.
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, role } = gate;

  // `id` is interpolated into a PostgREST filter expression below, where commas and
  // dots are syntax. Tree IDs (AL13-7) and QR codes (QR_AL13-7_v1) only ever use this
  // charset, so anything else is rejected before it can reshape the filter.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  }

  // Tree IDs are stored upper-case; QR payloads are matched exactly (they contain "_v1").
  const { data: tree } = await admin
    .from("trees")
    .select("*")
    .or(`tree_id.eq.${id.toUpperCase()},qr_code.eq.${id}`)
    .eq("status", "active")
    .maybeSingle<DbTree>();
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });

  // Everything else in ONE parallel batch — this is the page every scan opens, so each
  // sequential round trip is felt on a farm phone.
  const [
    { data: sets }, { data: cases }, { data: todos }, { data: plans }, { data: planTodos },
    { data: season }, { data: targets }, { data: stages }, { data: recentEvents }, { count: waitingReports }, handsOn,
  ] = await Promise.all([
    admin.from("set_state").select("*").eq("tree_id", tree.tree_id).is("closed_at", null)
      .order("bloom_date", { ascending: true }).returns<SetState[]>(),
    admin.from("problem_case_state").select("*").eq("tree_id", tree.tree_id)
      .in("status", ["open", "ready_to_close"]).order("opened_at").returns<ProblemCaseState[]>(),
    admin.from("case_todos").select("*").eq("tree_id", tree.tree_id)
      .order("due_date").order("day_offset").returns<CaseTodo[]>(),
    admin.from("care_plan_state").select("*").eq("tree_id", tree.tree_id).eq("status", "open")
      .order("day0").returns<CarePlanState[]>(),
    admin.from("care_todos").select("*").eq("tree_id", tree.tree_id)
      .order("sort_order").returns<CareTodo[]>(),
    admin.from("open_seasons").select("*").eq("tree_id", tree.tree_id).maybeSingle<OpenSeason>(),
    admin.from("growth_targets").select("*").eq("tree_id", tree.tree_id).returns<GrowthTarget[]>(),
    admin.from("growth_stages").select("*").eq("active", true).order("sort").returns<GrowthStage[]>(),
    // Stage history: the newest events of the last 200 days (a season's longest), narrowed to
    // this season's below — so it needn't wait for the season row.
    admin.from("growth_stage_events").select("*").eq("tree_id", tree.tree_id)
      .gte("at", new Date(Date.now() - SEASON_MAX_DAYS * 86_400_000).toISOString())
      .order("at", { ascending: false }).limit(100).returns<GrowthStageEvent[]>(),
    // Reports on this tree still waiting for a supervisor to sort them (042): the tree page
    // says so, so nobody reports the same thing again.
    admin.from("problem_report_inbox").select("log_id", { count: "exact", head: true }).eq("tree_id", tree.tree_id),
    handsOnSteps(admin),
  ]);
  // This season's stage history: everything since its first bloom.
  const bloomAt = season ? Date.parse(season.bloom_at) : NaN;
  const stageEvents = season ? (recentEvents ?? []).filter((e) => Date.parse(e.at) >= bloomAt) : [];

  return NextResponse.json({
    tree, sets: sets ?? [], cases: cases ?? [], todos: markNoProduct(todos ?? [], handsOn), waitingReports: waitingReports ?? 0,
    plans: plans ?? [], planTodos: planTodos ?? [], staff: role !== "worker",
    season: season ?? null, growthTargets: targets ?? [], stages: stages ?? [], stageEvents: stageEvents ?? [],
  });
}
