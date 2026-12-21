import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";
import { canAssignTo } from "@/lib/auth/hierarchy";

/**
 * PUT    /api/manager/problems/:caseId/assignee { workerId } — assign the whole case to one
 *        worker (or re-assign): every to-do of it tops their /today. Anyone may still do them.
 * DELETE /api/manager/problems/:caseId/assignee — back to "anyone".
 * Only a live case (open / waiting to close) can be (re)assigned; a closed case keeps who
 * had it, so a reopen picks up where it left off. A supervisor acts only on cases in their
 * zones, and assigns only their own team or themselves (`not_your_team`).
 */
async function liveCase(admin: SupabaseClient, caseId: string) {
  const { data } = await admin.from("problem_cases").select("status").eq("case_id", caseId).maybeSingle();
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (data.status !== "open" && data.status !== "ready_to_close") return NextResponse.json({ error: "case_not_open" }, { status: 409 });
  return null;
}

export async function PUT(request: Request, ctx: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await ctx.params;
  if (!z.string().uuid().safeParse(caseId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const parsed = z.object({ workerId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { workerId } = parsed.data;

  if (!(await itemInScope(admin, "problem_cases", caseId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const notLive = await liveCase(gate.admin, caseId);
  if (notLive) return notLive;
  const { data: worker } = await admin.from("workers").select("active, supervisor_id").eq("worker_id", workerId).maybeSingle();
  if (!worker?.active) return NextResponse.json({ error: "worker_not_found" }, { status: 404 });
  if (!canAssignTo({ userId, role: gate.role }, { workerId, supervisorId: worker.supervisor_id })) {
    return NextResponse.json({ error: "not_your_team" }, { status: 403 });
  }

  const { error } = await admin.from("problem_case_assignments")
    .upsert({ case_id: caseId, worker_id: workerId, assigned_by: userId, assigned_at: new Date().toISOString() });
  if (error) {
    console.error("case assign failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ caseId, workerId });
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await ctx.params;
  if (!z.string().uuid().safeParse(caseId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  if (!(await itemInScope(gate.admin, "problem_cases", caseId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const notLive = await liveCase(gate.admin, caseId);
  if (notLive) return notLive;
  const { error } = await gate.admin.from("problem_case_assignments").delete().eq("case_id", caseId);
  if (error) {
    console.error("case unassign failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ caseId, workerId: null });
}
