import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { toAuthPassword } from "@/lib/auth/pin";
import { reliabilityByWorker, emptyReliability } from "@/lib/derived";
import { isSupervisorId } from "@/lib/server/staff";

// GET  /api/manager/workers — every worker (active and deactivated) with live
//      reliability stats from the worker_stats view, and the live problems assigned to them
//      (worker_problem_load, 037), in one response. A supervisor gets only their own team
//      (workers.supervisor_id, 039) and themselves; admins and owners get everyone.
// POST /api/manager/workers — create a worker account. Workers have no email access,
//      so we mint a pseudo-email `${username}@farm.local` (same convention as
//      scripts/seed-users.ts) and hand the manager the credentials to write down.

export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId, role } = gate;
  let workersQ = admin.from("workers")
    .select("worker_id, language, active, trust_tier, supervisor_id, created_at, users!worker_id(display_name, display_name_en, role)");
  if (role === "manager") workersQ = workersQ.or(`supervisor_id.eq.${userId},worker_id.eq.${userId}`);

  const [{ data: workers, error }, reliability, load] = await Promise.all([
    workersQ.order("created_at", { ascending: true }),
    reliabilityByWorker(admin),
    // Live problems assigned to each worker and how many are overdue (037).
    admin.from("worker_problem_load").select("worker_id, assigned_live, overdue_cases")
      .returns<{ worker_id: string; assigned_live: number; overdue_cases: number }[]>(),
  ]);
  if (load.error) console.error("worker problem load failed:", load.error);
  const loadOf = new Map((load.data ?? []).map((l) => [l.worker_id, l]));
  if (error) {
    console.error("workers load failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  return NextResponse.json({
    workers: (workers ?? []).map((w) => ({
      ...w,
      reliability: reliability.get(w.worker_id) ?? emptyReliability(),
      problemLoad: { assigned: loadOf.get(w.worker_id)?.assigned_live ?? 0, overdue: loadOf.get(w.worker_id)?.overdue_cases ?? 0 },
    })),
  });
}

const CreateWorkerSchema = z.object({
  displayName: z.string().trim().min(1),
  displayNameEn: z.string().trim().max(100).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]+$/),
  // Worker PINs: 4–6 digits. Supabase's 6-char password minimum is satisfied by the
  // prefix lib/auth/pin.ts adds — a raw 4-digit password was what made this route 500.
  password: z.string().regex(/^\d{4,6}$/),
  language: z.enum(["my", "th", "en"]),
  /** The worker's team (a supervisor's user id). Admins/owners only; a supervisor's new
   *  worker always joins their own team. */
  supervisorId: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const body = await request.json().catch(() => null);
  const parsed = CreateWorkerSchema.safeParse(body);
  if (!parsed.success) {
    const pinBad = parsed.error.issues.some((i) => i.path[0] === "password");
    return NextResponse.json({ error: pinBad ? "weak_pin" : "bad_request" }, { status: 400 });
  }

  const { displayName, displayNameEn, username, password, language } = parsed.data;
  const supervisorId = gate.role === "manager" ? gate.userId : parsed.data.supervisorId ?? null;
  if (supervisorId && !(await isSupervisorId(admin, supervisorId))) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const email = `${username}@farm.local`;

  const { data: authData, error: authErr } = await admin.auth.admin.createUser({
    email,
    password: toAuthPassword(password),
    email_confirm: true,
  });

  if (authErr || !authData.user) {
    if (authErr?.code === "email_exists" || authErr?.message.includes("already been registered")) {
      return NextResponse.json({ error: "username_taken" }, { status: 409 });
    }
    if (authErr?.code === "weak_password") {
      return NextResponse.json({ error: "weak_pin" }, { status: 400 });
    }
    console.error("auth.admin.createUser error:", authErr);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const userId = authData.user.id;
  const rollback = async () => {
    await admin.from("users").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
  };

  const { error: userErr } = await admin
    .from("users")
    .insert({ id: userId, role: "worker", display_name: displayName, display_name_en: displayNameEn || null });
  if (userErr) {
    console.error("users insert error:", userErr);
    await rollback();
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const { error: workerErr } = await admin
    .from("workers")
    // assigned_zones only orders /today (zone letters); it used to be filled by paging
    // through every tree. The team is supervisor_id (039).
    .insert({ worker_id: userId, language, assigned_zones: [], trust_tier: "audit", supervisor_id: supervisorId });
  if (workerErr) {
    console.error("workers insert error:", workerErr);
    await rollback();
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // The PIN is echoed back once so the manager can hand it over; it's stored only as a
  // hash inside Supabase Auth and can't be retrieved later (only reset).
  return NextResponse.json({ worker: { id: userId, displayName, username, email, password, language } });
}
