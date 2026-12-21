import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkFields } from "@/lib/validation/fields";
import { checkBounds, BOUNDS_FLAG_PREFIX } from "@/lib/validation/bounds";
import { normalizeFormData } from "@/lib/validation/normalize";
import { CORRECTION_ERROR_STATUS } from "@/lib/logCorrections";
import { hydrateTaskDef } from "@/lib/server/taskDefs";
import { stepHidesProduct, withoutProduct } from "@/lib/server/stepProducts";
import type { DbTaskDefinition, DbTaskLog } from "@/types/database";

// Correct / void a submitted record — shared by the worker routes (/api/my-logs/…: own
// records, same Bangkok day only) and the manager routes (/api/manager/logs/…: any record,
// any time). Neither mutates the original row: the RPCs append a correction/void row
// (locking the record, so it can't race a concurrent amendment) and re-sync its set.
// The caller's gate decides `staff`; the RPC enforces ownership and the same-day window.

export interface Actor {
  admin: SupabaseClient;
  userId: string;
  staff: boolean;
}

const CorrectBody = z.object({
  formData: z.record(z.string(), z.unknown()),
  reason: z.string().trim().min(1),
});
const VoidBody = z.object({ reason: z.string().trim().min(1) });

function rpcResult(result: { error?: string; log_id?: string } | null, error: { code?: string } | null, what: string) {
  if (error || !result) {
    // The one-void-per-record unique index turns a concurrent double void into this.
    if (error?.code === "23505") return NextResponse.json({ error: "already_voided" }, { status: 409 });
    console.error(`${what} failed:`, error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (result.error) {
    return NextResponse.json(result, { status: CORRECTION_ERROR_STATUS[result.error] ?? 422 });
  }
  return NextResponse.json({ logId: result.log_id });
}

export async function correctLog(request: Request, logId: string, { admin, userId, staff }: Actor) {
  const parsed = CorrectBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "reason_required" }, { status: 400 });

  const { data: requested } = await admin
    .from("task_logs")
    .select("log_id, correction_of_log_id")
    .eq("log_id", logId)
    .maybeSingle<Pick<DbTaskLog, "log_id" | "correction_of_log_id">>();
  if (!requested) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const rootId = requested.correction_of_log_id ?? requested.log_id;
  const [{ data: root }, { data: current }] = await Promise.all([
    admin.from("task_logs").select("validation_flags, step_id, plan_step_id, task_definitions(fields)").eq("log_id", rootId)
      .maybeSingle<Pick<DbTaskLog, "validation_flags" | "step_id" | "plan_step_id"> & { task_definitions: Pick<DbTaskDefinition, "fields"> | null }>(),
    admin.from("effective_task_logs").select("form_data").eq("log_id", rootId)
      .maybeSingle<{ form_data: Record<string, unknown> }>(),
  ]);
  if (!root?.task_definitions) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const allFields = (await hydrateTaskDef(admin, root.task_definitions)).fields;
  // A plan step that uses no product (040): a correction doesn't require one either (an
  // older record that has one keeps it).
  const noProduct = await stepHidesProduct(admin, root.plan_step_id
    ? { stepId: root.plan_step_id, planStep: true }
    : { stepId: root.step_id, planStep: false });
  const fieldsDef = noProduct ? withoutProduct(allFields) : allFields;
  const formData = normalizeFormData(parsed.data.formData, fieldsDef);
  // Photos are evidence of the visit: a correction keeps them as they are (the amend form
  // shows them read-only), whatever the request says.
  for (const f of fieldsDef) {
    if (f.type !== "photo") continue;
    if (current?.form_data?.[f.field_id] !== undefined) formData[f.field_id] = current.form_data[f.field_id];
    else delete formData[f.field_id];
  }

  const fields = checkFields(formData, fieldsDef);
  if (!fields.ok) return NextResponse.json({ error: "submission_rejected", ...fields.rejection }, { status: 422 });
  const bounds = checkBounds(formData, fieldsDef);
  if (!bounds.ok) return NextResponse.json({ error: "submission_rejected", ...bounds.rejection }, { status: 422 });

  // Presence/timing flags describe the original visit and still apply; value-range flags
  // are recomputed here; domain flags (over-harvest) are recomputed by the RPC.
  const flags = [...root.validation_flags.filter((f) => !f.startsWith(BOUNDS_FLAG_PREFIX)), ...bounds.flags];

  const { data, error } = await admin.rpc("correct_task_log", {
    p_log_id: logId, p_actor: userId, p_staff: staff, p_form: formData, p_flags: flags, p_reason: parsed.data.reason,
  });
  return rpcResult(data, error, "correct_task_log");
}

export async function voidLog(request: Request, logId: string, { admin, userId, staff }: Actor) {
  const parsed = VoidBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "reason_required" }, { status: 400 });

  const { data, error } = await admin.rpc("void_task_log", {
    p_log_id: logId, p_actor: userId, p_staff: staff, p_reason: parsed.data.reason,
  });
  return rpcResult(data, error, "void_task_log");
}
