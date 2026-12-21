import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";
import { personName } from "@/lib/personName";
import { stepHidesProduct } from "@/lib/server/stepProducts";

// GET /api/manager/logs/:logId — one record as it stands now (effective_task_logs) plus
// its full audit trail (original + corrections + void) and any alerts it raised. This
// is the evidence a manager needs before resolving or dismissing an alert.
export async function GET(_request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const { logId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  if (!(await itemInScope(admin, "task_logs", logId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (!/^[0-9a-f-]{36}$/i.test(logId)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data: row } = await admin.from("task_logs").select("log_id, correction_of_log_id").eq("log_id", logId).maybeSingle();
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const rootId = row.correction_of_log_id ?? row.log_id;

  const [effective, trail, alerts, root] = await Promise.all([
    admin.from("effective_task_logs").select("*").eq("log_id", rootId).maybeSingle(),
    admin.from("task_logs")
      .select("log_id, correction_type, correction_reason, submitted_at, form_data, validation_status, validation_flags, amender:users!task_logs_amended_by_fkey(display_name, display_name_en)")
      .or(`log_id.eq.${rootId},correction_of_log_id.eq.${rootId}`)
      .order("submitted_at", { ascending: true }),
    admin.from("alerts").select("alert_id, tier, subtype, status, created_at").eq("triggered_by_log_id", rootId),
    // task_logs.worker_id references workers, and workers.worker_id references users, so
    // the name is two hops away. (`users:worker_id(…)` looked up display_name on workers,
    // failed, and — unchecked — left `root` null, so every log page showed an error.)
    admin.from("task_logs")
      .select("log_id, tree_id, task_def_id, task_type, worker_id, submitted_at, gps_delta_meters, photo_url, validation_flags, form_data, qr_value, step_id, plan_step_id, workers(users!worker_id(display_name, display_name_en)), set:sets!task_logs_set_id_fkey(color, bloom_date)")
      .eq("log_id", rootId)
      .maybeSingle(),
  ]);

  const failed = [effective, trail, alerts, root].find((r) => r.error);
  if (failed) {
    console.error("log detail failed:", failed.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const { workers, ...rootRow } = root.data as unknown as Record<string, unknown> & {
    workers: { users: { display_name: string; display_name_en: string | null } | null } | null;
  };
  // The record's step uses no product (040): the correction form hides the picker.
  const hideProduct = await stepHidesProduct(admin, rootRow.plan_step_id
    ? { stepId: rootRow.plan_step_id as string, planStep: true }
    : { stepId: rootRow.step_id as string | null, planStep: false });
  return NextResponse.json({
    rootId,
    hideProduct,
    // Null when the record was voided — the root row is still returned for the trail.
    effective: effective.data,
    root: { ...rootRow, worker_name: workers?.users ? personName(workers.users) : null },
    trail: (trail.data ?? []).map(({ amender, ...r }) => ({
      ...r,
      amended_by_name: amender ? personName(amender as unknown as { display_name: string; display_name_en: string | null }) : null,
    })),
    alerts: alerts.data ?? [],
  });
}
