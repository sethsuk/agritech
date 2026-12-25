import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";
import { personName } from "@/lib/personName";
import type { ProblemCaseState, ProblemPlanStep, ProblemReportInboxRow } from "@/types/database";

/**
 * GET  /api/manager/problems/reports/:logId — one worker report to sort (042): the report,
 *      its review if it was already sorted (and the cases it became), the problems already
 *      live on the tree, the problem list, and every problem's plan (its steps and the
 *      products they suggest — shown as soon as a problem is picked, farm, Dec 2026).
 * POST /api/manager/problems/reports/:logId — sort it: { problems: [{ problemType, severity }],
 *      note? }. An empty list = "no problem found". All or nothing (sort_problem_report).
 */
export async function GET(_request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const { logId } = await ctx.params;
  if (!z.string().uuid().safeParse(logId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  if (!(await itemInScope(admin, "task_logs", logId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data: log } = await admin.from("effective_task_logs")
    .select("log_id, tree_id, zone, side, worker_id, worker_name, submitted_at, form_data, task_type")
    .eq("log_id", logId).maybeSingle();
  if (!log || log.task_type !== "problem_report") return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [review, linked, live, problemTypes, steps] = await Promise.all([
    admin.from("problem_report_reviews").select("outcome, at, note, users(display_name, display_name_en)")
      .eq("report_log_id", logId).maybeSingle(),
    admin.from("problem_case_reports").select("case_id, problem_cases(problem_type_id, plan_started_at)").eq("report_log_id", logId),
    admin.from("problem_case_state").select("case_id, problem_type_id, name_th, name_my, name_en, icon, severity, status")
      .eq("tree_id", log.tree_id).in("status", ["open", "ready_to_close"]).order("opened_at")
      .returns<Pick<ProblemCaseState, "case_id" | "problem_type_id" | "name_th" | "name_my" | "name_en" | "icon" | "severity" | "status">[]>(),
    admin.from("problem_types").select("problem_type_id, problem_group, name_th, name_my, name_en, icon")
      .eq("active", true).order("sort_order"),
    admin.from("problem_steps").select("step_id, problem_type_id, kind, day_offset, grace_days, action_th, action_my, action_en, suggested_products, confirmed, no_product")
      .eq("active", true).order("problem_type_id").order("day_offset").order("kind", { ascending: false })
      .returns<ProblemPlanStep[]>(),
  ]);
  const severity = typeof log.form_data?.severity === "string" && /^[1-4]$/.test(log.form_data.severity) ? Number(log.form_data.severity) : null;
  const r = review.data as unknown as { outcome: "cases" | "no_problem"; at: string; note: string | null; users: { display_name: string; display_name_en: string | null } | null } | null;

  return NextResponse.json({
    report: { ...log, severity } as ProblemReportInboxRow,
    review: r ? { outcome: r.outcome, at: r.at, note: r.note, actor_name: r.users ? personName(r.users) : null } : null,
    cases: (linked.data ?? []).map((l) => {
      const c = l.problem_cases as unknown as { problem_type_id: string; plan_started_at: string } | null;
      return { case_id: l.case_id as string, problem_type_id: c?.problem_type_id ?? "", plan_started_at: c?.plan_started_at ?? null };
    }),
    liveCases: live.data ?? [],
    problemTypes: problemTypes.data ?? [],
    steps: steps.data ?? [],
  });
}

const SortSchema = z.object({
  problems: z.array(z.object({ problemType: z.string().min(1).max(64), severity: z.number().int().min(1).max(4) })).max(10),
  note: z.string().trim().max(500).optional(),
});

const ERROR_STATUS: Record<string, number> = {
  not_found: 404, report_already_sorted: 409, invalid_problem_type: 422, bad_request: 400, forbidden: 403,
};

export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const { logId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const parsed = SortSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(logId).success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!(await itemInScope(admin, "task_logs", logId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data, error } = await admin.rpc("sort_problem_report", {
    p_report: logId, p_actor: userId,
    p_problems: parsed.data.problems.map((p) => ({ problem_type: p.problemType, severity: p.severity })),
    p_note: parsed.data.note || null,
  });
  if (error || !data) {
    console.error("sort_problem_report failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: ERROR_STATUS[String(data.error)] ?? 422 });
  return NextResponse.json({ caseIds: data.case_ids ?? [] });
}
