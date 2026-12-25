import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import { validate } from "@/lib/validation";
import { normalizeFormData } from "@/lib/validation/normalize";
import { hydrateTaskDef } from "@/lib/server/taskDefs";
import { stepHidesProduct, withoutProduct } from "@/lib/server/stepProducts";
import { checkSubmission, logRow, RPC_ERROR_STATUS, SubmissionSchema } from "@/lib/server/logSubmission";
import { photoFieldsAreOwn } from "@/lib/server/photos";
import type { DbTree, DbTaskDefinition } from "@/types/database";

/**
 * POST /api/submit-log
 *
 * Verifies the signed token, runs fraud validation (presence / timing / fields /
 * bounds), then hands the log to the submit_task_log RPC, which inserts it together
 * with every consequence — set creation/closure, pest/fraud/over-harvest alerts — in
 * ONE transaction. There are no fire-and-forget side effects to lose.
 *
 * Errors are `{ error: <code>, ...details }`; the client maps codes to translated text.
 */
export async function POST(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const body = await request.json().catch(() => null);
  const parsed = SubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const { qrValue, gpsLat, gpsLong, gpsAccuracy } = parsed.data;
  const checked = checkSubmission(parsed.data, userId);
  if (!checked.ok) return checked.response;
  const { token } = checked;
  // A whole-tree treatment form (045) names no problem: it is saved by submit-treatments.
  if (token.wholeTree) return NextResponse.json({ error: "token_invalid" }, { status: 400 });

  const [{ data: tree }, { data: rawDef }] = await Promise.all([
    admin.from("trees").select("*").eq("tree_id", token.treeId).maybeSingle<DbTree>(),
    admin.from("task_definitions").select("*").eq("task_def_id", token.taskDefId).maybeSingle<DbTaskDefinition>(),
  ]);
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  if (!rawDef) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
  // Problem / product pickers validate against the live DB lists.
  const hydrated = await hydrateTaskDef(admin, rawDef);
  // A plan step that uses no product (040): its form has no product picker, so none is
  // required — and none is stored, whatever the request says.
  const noProduct = token.stageId
    ? await stepHidesProduct(admin, { stageId: token.stageId })
    : await stepHidesProduct(admin, { stepId: token.stepId, planStep: !!token.planId });
  const taskDef = noProduct ? { ...hydrated, fields: withoutProduct(hydrated.fields) } : hydrated;

  // Numbers as JSON numbers ("5.0" → 5), so SQL's integer checks agree with validation.
  const formData = normalizeFormData(parsed.data.formData, taskDef.fields);
  if (noProduct) for (const f of hydrated.fields) if (f.type === "product_picker") delete formData[f.field_id];
  // Photo fields (problem reports, treatments, checks) follow the same own-folder rule.
  if (!photoFieldsAreOwn(formData, taskDef.fields, userId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const submittedAt = new Date();
  const validation = validate({
    tree,
    taskDef,
    qrValue,
    qrScannedAt: new Date(token.qrScannedAt),
    formOpenedAt: new Date(token.formOpenedAt),
    submittedAt,
    gpsLat,
    gpsLong,
    gpsAccuracy,
    formData,
  });

  if (validation.status === "rejected") {
    return NextResponse.json(
      { error: "submission_rejected", ...validation.rejection },
      { status: 422 },
    );
  }

  // Ribbons: one log and one group per colour (041). A problem report is one log with no
  // case — the zone's supervisor sorts it into problems (042).
  const rpcName = taskDef.task_type === "ribbon_tag" ? "submit_ribbon_tags" : "submit_task_log";
  const { data: result, error: rpcErr } = await admin.rpc(rpcName, {
    p: {
      ...logRow({ token, taskDef, userId, submittedAt, body: parsed.data, gpsDistanceMeters: validation.gpsDistanceMeters }),
      case_id: token.caseId ?? null,
      // A care-plan step's id goes in plan_step_id (030); step_id is a problem plan step.
      step_id: token.planId ? null : token.stepId ?? null,
      plan_id: token.planId ?? null,
      plan_step_id: token.planId ? token.stepId ?? null : null,
      // "I did this" on a growth stage (041); set_id only for a group stage.
      stage_id: token.stageId ?? null,
      ...(token.stageId ? { set_id: token.setId ?? null } : {}),
      form_data: formData,
      validation_status: validation.status,
      validation_flags: validation.flags,
    },
  });

  if (rpcErr || !result) {
    console.error(`${rpcName} failed:`, rpcErr);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (result.error) {
    return NextResponse.json(result, { status: RPC_ERROR_STATUS[result.error] ?? 422 });
  }

  return NextResponse.json({
    logId: result.log_id,
    validationStatus: result.validation_status,
    validationFlags: result.validation_flags,
    caseId: result.case_id ?? null,
    /** Ribbons (041): the groups created, in farm order. */
    setIds: Array.isArray(result.set_ids) ? result.set_ids : result.set_id ? [result.set_id] : [],
  });
}
