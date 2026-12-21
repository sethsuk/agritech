import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";
import type { DbTaskLog } from "@/types/database";
import { stepHidesProduct } from "@/lib/server/stepProducts";

// GET /api/my-logs/:logId — one record's full audit trail: the original submission
// plus every correction/void that amends it, oldest first. :logId may be the root
// log or any correction/void row in its chain — both resolve to the same trail.

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ logId: string }> },
) {
  const { logId } = await ctx.params;

  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const { data: requested, error: fetchErr } = await admin
    .from("task_logs")
    .select("*")
    .eq("log_id", logId)
    .maybeSingle<DbTaskLog>();

  if (fetchErr || !requested) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (requested.worker_id !== userId) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const rootId = requested.correction_of_log_id ?? requested.log_id;

  const { data: trail, error: trailErr } = await admin
    .from("task_logs")
    .select("*")
    .or(`log_id.eq.${rootId},correction_of_log_id.eq.${rootId}`)
    .order("submitted_at", { ascending: true })
    .returns<DbTaskLog[]>();

  if (trailErr || !trail) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // The record's step uses no product (040): the correction form hides the picker.
  const root = trail.find((r) => r.log_id === rootId);
  const hideProduct = await stepHidesProduct(admin, root?.plan_step_id
    ? { stepId: root.plan_step_id, planStep: true }
    : { stepId: root?.step_id, planStep: false });

  return NextResponse.json({ rootLogId: rootId, trail, hideProduct });
}
