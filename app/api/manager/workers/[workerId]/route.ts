import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { toAuthPassword } from "@/lib/auth/pin";
import { reliabilityFor } from "@/lib/derived";
import { canEditAccount } from "@/lib/auth/hierarchy";
import { isSupervisorId } from "@/lib/server/staff";
import type { DbUser, DbWorker } from "@/types/database";

// GET   /api/manager/workers/:workerId — worker + live reliability + recent logs.
// PATCH /api/manager/workers/:workerId — edit name/language/trust tier/team, deactivate or
//       reactivate (soft delete — history is kept), or reset the PIN.
// Who may see / edit whom: lib/auth/hierarchy.ts. A supervisor sees only their own team
// (and themselves); everyone else answers 404 to them.

const WORKER_SELECT = "*, users!worker_id(id, display_name, display_name_en, role, zone_sides)";

export async function GET(_request: Request, ctx: { params: Promise<{ workerId: string }> }) {
  const { workerId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const [{ data: worker }, { data: recentLogs }, reliability, { data: timeliness }, { data: load }] = await Promise.all([
    admin.from("workers").select(WORKER_SELECT).eq("worker_id", workerId).maybeSingle(),
    admin.from("effective_task_logs")
      .select("log_id, task_def_id, task_type, tree_id, submitted_at, validation_status, validation_flags")
      .eq("worker_id", workerId)
      .order("submitted_at", { ascending: false })
      .limit(20),
    reliabilityFor(admin, workerId),
    // Problem plan steps done on time / late (90 days) and assigned to-dos overdue (025).
    admin.from("worker_problem_timeliness").select("on_time, late, assigned_overdue").eq("worker_id", workerId).maybeSingle(),
    // Live problems assigned to them, and how many are overdue (037).
    admin.from("worker_problem_load").select("assigned_live, overdue_cases").eq("worker_id", workerId).maybeSingle(),
  ]);
  if (!worker) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (gate.role === "manager" && worker.worker_id !== gate.userId && worker.supervisor_id !== gate.userId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({
    worker, recentLogs: recentLogs ?? [], reliability,
    timeliness: timeliness ?? { on_time: 0, late: 0, assigned_overdue: 0 },
    problemLoad: { assigned: load?.assigned_live ?? 0, overdue: load?.overdue_cases ?? 0 },
  });
}

const PatchSchema = z.object({
  displayName: z.string().trim().min(1).optional(),
  /** English spelling of the name; "" clears it. */
  displayNameEn: z.string().trim().max(100).optional(),
  language: z.enum(["my", "th", "en"]).optional(),
  active: z.boolean().optional(),
  trustTier: z.enum(["trusted", "standard", "audit"]).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
  /** The worker's team (a supervisor's user id, or null). Admins and owners only. */
  supervisorId: z.string().uuid().nullable().optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ workerId: string }> }) {
  const { workerId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const body = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    const pinBad = parsed.error.issues.some((i) => i.path[0] === "pin");
    return NextResponse.json({ error: pinBad ? "weak_pin" : "bad_request" }, { status: 400 });
  }
  const { displayName, displayNameEn, language, active, trustTier, pin, supervisorId } = parsed.data;
  if ([displayName, displayNameEn, language, active, trustTier, pin, supervisorId].every((v) => v === undefined)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Every staff account has a workers row too (027), so check WHOSE account this is
  // (lib/auth/hierarchy.ts): a supervisor may only change their own team; an admin also
  // supervisors; an owner also admins; nobody changes an owner here. (Otherwise a
  // supervisor could reset the owner's PIN and sign in as them, or ban them.)
  const { data: target } = await admin.from("users").select("role")
    .eq("id", workerId).maybeSingle<Pick<DbUser, "role">>();
  const { data: exists } = await admin.from("workers").select("worker_id, supervisor_id").eq("worker_id", workerId).maybeSingle();
  const allowed = !!target && !!exists && canEditAccount(
    { userId: gate.userId, role: gate.role },
    { id: workerId, role: target.role, supervisorId: exists.supervisor_id },
  );
  if (!allowed) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // Moving someone between teams is an admin's / owner's job, and only workers have a team.
  if (supervisorId !== undefined) {
    if (gate.role === "manager" || target.role !== "worker") return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (supervisorId && !(await isSupervisorId(admin, supervisorId))) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  if (displayName !== undefined || displayNameEn !== undefined) {
    const names: Partial<DbUser> = {};
    if (displayName !== undefined) names.display_name = displayName;
    if (displayNameEn !== undefined) names.display_name_en = displayNameEn || null;
    const { error } = await admin.from("users").update(names).eq("id", workerId);
    if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // Auth-side changes: deactivation must actually block login (ban the auth user —
  // 100 years ≈ indefinite — and lift it on reactivation); a PIN reset sets a new
  // prefixed password (lib/auth/pin.ts). requireWorker() also refuses inactive workers,
  // which covers the window before an already-issued session expires.
  const authUpdate: { ban_duration?: string; password?: string } = {};
  if (active !== undefined) authUpdate.ban_duration = active ? "none" : "876000h";
  if (pin !== undefined) authUpdate.password = toAuthPassword(pin);
  if (Object.keys(authUpdate).length > 0) {
    const { error } = await admin.auth.admin.updateUserById(workerId, authUpdate);
    if (error) {
      console.error("worker auth update failed:", error);
      return NextResponse.json({ error: "server_error" }, { status: 500 });
    }
  }

  const workerUpdate: Partial<DbWorker> = {};
  if (language !== undefined) workerUpdate.language = language;
  if (supervisorId !== undefined) workerUpdate.supervisor_id = supervisorId;
  if (active !== undefined) workerUpdate.active = active;
  if (trustTier !== undefined) {
    workerUpdate.trust_tier = trustTier;
    workerUpdate.trust_tier_set_by = gate.userId;
    workerUpdate.trust_tier_changed_at = new Date().toISOString();
  }
  if (Object.keys(workerUpdate).length > 0) {
    const { error } = await admin.from("workers").update(workerUpdate).eq("worker_id", workerId);
    if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const { data: worker } = await admin.from("workers").select(WORKER_SELECT).eq("worker_id", workerId).single();
  return NextResponse.json({ worker });
}
