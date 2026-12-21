import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CaseAssignee, GrowthStage, GrowthStageEvent, GrowthTarget, OpenSeason, CarePlanState, CareTodo, CaseTodo, DbTree, ProblemCaseReporters, ProblemCaseState, SetState } from "@/types/database";

// GET /api/trees/:id — look up an active tree by tree_id OR qr_code, plus its OPEN sets
// with live counts (remaining fruit etc. from the set_state view). The worker's harvest
// and fruit-count forms pick from these sets, and bloom greys out ribbons in use.
// Also its live problem cases (open / waiting to close) and their plan to-dos (024), and its
// open care plans with their steps (030). `staff`: the viewer may log staff-only steps.
// And the bloom → harvest guide (041): the open season, what to look at (the tree before
// ribbons, then each ribbon group) with its likely stage, the stage list, and this season's
// stage history.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // `id` is interpolated into a PostgREST filter expression below, where commas and
  // dots are syntax. Tree IDs (AL13-7) and QR codes (QR_AL13-7_v1) only ever use this
  // charset, so anything else is rejected before it can reshape the filter.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  }

  const admin = createAdminClient();
  // Tree IDs are stored upper-case; QR payloads are matched exactly (they contain "_v1").
  const { data: tree } = await admin
    .from("trees")
    .select("*")
    .or(`tree_id.eq.${id.toUpperCase()},qr_code.eq.${id}`)
    .eq("status", "active")
    .maybeSingle<DbTree>();
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });

  const [
    { data: sets }, { data: cases }, { data: todos }, { data: plans }, { data: planTodos },
    { data: season }, { data: targets }, { data: stages },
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
  ]);
  // This season's stage history: everything since its first bloom.
  const { data: stageEvents } = season
    ? await admin.from("growth_stage_events").select("*").eq("tree_id", tree.tree_id)
        .gte("at", season.bloom_at).order("at", { ascending: false }).limit(100).returns<GrowthStageEvent[]>()
    : { data: [] as GrowthStageEvent[] };

  // Which live cases the viewer has reported: the report form greys those out (the same
  // person can't report a live problem twice); anyone else's report is added to the case (035).
  const caseIds = (cases ?? []).map((c) => c.case_id);
  // And who has each case (036): the card offers "take this problem" when nobody does.
  const [{ data: reporters }, { data: assigned }] = caseIds.length
    ? await Promise.all([
        admin.from("problem_case_reporters").select("case_id, reporter_ids").in("case_id", caseIds)
          .returns<Pick<ProblemCaseReporters, "case_id" | "reporter_ids">[]>(),
        admin.from("problem_case_assignments").select("case_id, worker_id, workers(users!worker_id(display_name, display_name_en))").in("case_id", caseIds),
      ])
    : [{ data: [] }, { data: [] }];
  const mine = new Set((reporters ?? []).filter((r) => r.reporter_ids.includes(session.userId)).map((r) => r.case_id));
  const assigneeOf = new Map((assigned ?? []).map((a) => [a.case_id as string, {
    worker_id: a.worker_id as string,
    users: (a.workers as unknown as { users: CaseAssignee["users"] } | null)?.users ?? null,
  } satisfies CaseAssignee]));

  return NextResponse.json({
    tree, sets: sets ?? [], cases: (cases ?? []).map((c) => {
      const assignee = assigneeOf.get(c.case_id) ?? null;
      return { ...c, reported_by_me: mine.has(c.case_id), assignee, assigned_to_me: assignee?.worker_id === session.userId };
    }), todos: todos ?? [],
    plans: plans ?? [], planTodos: planTodos ?? [], staff: session.role !== "worker",
    season: season ?? null, growthTargets: targets ?? [], stages: stages ?? [], stageEvents: stageEvents ?? [],
  });
}
