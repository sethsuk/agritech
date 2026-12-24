import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";
import { isOwnPhotoUrl } from "@/lib/server/photos";
import { withNoProduct } from "@/lib/server/stepProducts";
import type { CaseTodo } from "@/types/database";

/**
 * GET   /api/manager/problems/:caseId — one case: its state, every live log (report,
 *       treatments, checks — photos are in form_data; the worker reports it was sorted from,
 *       042), the manager's actions, the plan's to-dos, and the problem list (for re-diagnosis).
 * PATCH /api/manager/problems/:caseId — manager_case_action: set_severity, set_problem_type,
 *       extend, close (photo required — the crew lead's own upload), reopen.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await ctx.params;
  if (!z.string().uuid().safeParse(caseId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  if (!(await itemInScope(admin, "problem_cases", caseId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [pcase, logs, actions, todos, problemTypes, sources] = await Promise.all([
    admin.from("problem_case_state").select("*").eq("case_id", caseId).maybeSingle(),
    admin.from("problem_case_logs")
      .select("log_id, task_def_id, task_type, step_id, worker_id, worker_name, submitted_at, form_data, validation_status, validation_flags, latest_correction_id")
      .eq("case_id", caseId).order("submitted_at", { ascending: true }),
    admin.from("problem_case_actions").select("action_id, action, at, severity, problem_type_id, photo_url, note, users(display_name, display_name_en)")
      .eq("case_id", caseId).order("at", { ascending: true }),
    admin.from("case_todos").select("*").eq("case_id", caseId).order("due_date").order("day_offset"),
    admin.from("problem_types").select("problem_type_id, problem_group, name_th, name_my, name_en, icon")
      .eq("active", true).order("sort_order"),
    // The worker reports a supervisor sorted into this case (042) — they carry no case_id.
    admin.from("problem_case_reports").select("report_log_id").eq("case_id", caseId),
  ]);
  const sourceIds = (sources.data ?? []).map((r) => r.report_log_id);
  const { data: sourceLogs } = sourceIds.length
    ? await admin.from("effective_task_logs")
        .select("log_id, task_def_id, task_type, worker_id, worker_name, submitted_at, form_data, validation_status, validation_flags, latest_correction_id")
        .in("log_id", sourceIds)
    : { data: [] };
  if (!pcase.data) return NextResponse.json({ error: "not_found" }, { status: 404 });


  return NextResponse.json({
    case: pcase.data,
    logs: [...(logs.data ?? []), ...(sourceLogs ?? []).map((l) => ({ ...l, step_id: null }))]
      .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at)),
    actions: actions.data ?? [],
    todos: await withNoProduct(admin, (todos.data ?? []) as CaseTodo[]),
    problemTypes: problemTypes.data ?? [],
  });
}

const PatchSchema = z.object({
  action: z.enum(["set_severity", "set_problem_type", "extend", "close", "reopen"]),
  severity: z.number().int().min(1).max(4).optional(),
  problemType: z.string().max(64).optional(),
  photoUrl: z.string().url().optional(),
  note: z.string().trim().max(500).optional(),
});

const ERROR_STATUS: Record<string, number> = {
  not_found: 404, case_not_open: 409, problem_already_open: 409, close_photo_required: 422,
  invalid_problem_type: 422, bad_request: 400,
};

export async function PATCH(request: Request, ctx: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const parsed = PatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(caseId).success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!(await itemInScope(admin, "problem_cases", caseId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { action, severity, problemType, photoUrl, note } = parsed.data;
  // The closing photo must be the crew lead's own upload (upload-photo puts it in their folder).
  if (photoUrl && !isOwnPhotoUrl(photoUrl, userId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { data, error } = await admin.rpc("manager_case_action", {
    p_case: caseId, p_actor: userId, p_action: action, p_severity: severity ?? null,
    p_problem_type: problemType ?? null, p_photo_url: photoUrl ?? null, p_note: note || null,
  });
  if (error || !data) {
    console.error("manager_case_action failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: ERROR_STATUS[String(data.error)] ?? 422 });
  return NextResponse.json({ caseId });
}
