import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";

/**
 * POST /api/problems/:caseId/claim — a worker takes a live problem nobody has yet
 * ("รับงานนี้" on the tree page; owner, Dec 2026: problems open to anyone get neglected).
 * The first tap wins: the insert does nothing if the case already has someone, and the
 * caller then gets `case_already_assigned` unless that someone is them. Supervisors
 * reassign from the case page (problems/:caseId/assignee), never here.
 */
export async function POST(_request: Request, ctx: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await ctx.params;
  if (!z.string().uuid().safeParse(caseId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const [{ data: pcase }, { data: me }] = await Promise.all([
    admin.from("problem_cases").select("status").eq("case_id", caseId).maybeSingle(),
    admin.from("workers").select("active").eq("worker_id", userId).maybeSingle(),
  ]);
  if (!pcase) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (pcase.status !== "open" && pcase.status !== "ready_to_close") return NextResponse.json({ error: "case_not_open" }, { status: 409 });
  // Every field-work account has a workers row (027) — except the hidden dev supervisor.
  if (!me?.active) return NextResponse.json({ error: "worker_not_found" }, { status: 404 });

  const { error } = await admin.from("problem_case_assignments")
    .upsert({ case_id: caseId, worker_id: userId, assigned_by: userId, assigned_at: new Date().toISOString() },
      { onConflict: "case_id", ignoreDuplicates: true });
  if (error) {
    console.error("claim failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  const { data: now } = await admin.from("problem_case_assignments").select("worker_id").eq("case_id", caseId).maybeSingle();
  if (now?.worker_id !== userId) return NextResponse.json({ error: "case_already_assigned" }, { status: 409 });
  return NextResponse.json({ caseId, workerId: userId });
}
