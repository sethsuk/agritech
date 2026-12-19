import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAccountAdmin } from "@/lib/auth/gate";
import { toAuthPassword } from "@/lib/auth/pin";
import { creatableRoles } from "@/lib/auth/hierarchy";
import { personName } from "@/lib/personName";
import { ZoneSidesSchema } from "@/lib/server/staff";
import type { UserRole } from "@/types/database";

// GET  /api/owner/managers — the Staff page: admins and supervisors (with login-active
//      status, role and a supervisor's zones).
// POST /api/owner/managers — create an admin or a supervisor account.
// Owners and admins (lib/auth/hierarchy.ts: only an owner creates admins).

export async function GET() {
  const gate = await requireAccountAdmin();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const { data: managers, error } = await admin
    .from("users")
    .select("id, role, display_name, display_name_en, zone_sides, created_at")
    .in("role", ["admin", "manager"])
    .order("created_at")
    .returns<{ id: string; role: UserRole; display_name: string; display_name_en: string | null; zone_sides: string[] | null; created_at: string }[]>();

  if (error) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // public.users has no `active` column (unlike workers) — ban state lives on the auth
  // user. One listUsers pass instead of a getUserById round trip per manager.
  const ids = new Set((managers ?? []).map((m) => m.id));
  const authById = new Map<string, { email: string | null; active: boolean }>();
  for (let page = 1; page <= 20 && authById.size < ids.size; page++) {
    const { data, error: listErr } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (listErr) return NextResponse.json({ error: "server_error" }, { status: 500 });
    for (const u of data.users) {
      if (!ids.has(u.id)) continue;
      const bannedUntil = (u as { banned_until?: string | null }).banned_until;
      authById.set(u.id, {
        email: u.email ?? null,
        active: !bannedUntil || new Date(bannedUntil).getTime() <= Date.now(),
      });
    }
    if (data.users.length < 200) break;
  }
  const withStatus = (managers ?? []).map((m) => ({
    id: m.id,
    role: m.role,
    zoneSides: m.zone_sides ?? [],
    displayName: personName(m),
    email: authById.get(m.id)?.email ?? null,
    active: authById.get(m.id)?.active ?? true,
  }));

  return NextResponse.json({ managers: withStatus });
}

const CreateManagerSchema = z.object({
  displayName: z.string().trim().min(1),
  displayNameEn: z.string().trim().max(100).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]+$/, "invalid_username"),
  // Staff accounts: 8+ characters. (This used to accept 4, which Supabase Auth rejects
  // below 6 — the same bug that made "add worker" return a 500.)
  password: z.string().min(8),
  role: z.enum(["admin", "manager"]).default("manager"),
  /** A supervisor's zones; ignored for an admin (whole farm). */
  zoneSides: ZoneSidesSchema.default([]),
});

export async function POST(request: Request) {
  const gate = await requireAccountAdmin();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const body = await request.json().catch(() => null);
  const parsed = CreateManagerSchema.safeParse(body);
  if (!parsed.success) {
    const pwBad = parsed.error.issues.some((i) => i.path[0] === "password");
    return NextResponse.json({ error: pwBad ? "weak_password" : "bad_request" }, { status: 400 });
  }

  const { displayName, displayNameEn, username, password, role, zoneSides } = parsed.data;
  if (!creatableRoles(gate.role).includes(role)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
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
      return NextResponse.json({ error: "weak_password" }, { status: 400 });
    }
    console.error("auth.admin.createUser error:", authErr);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const userId = authData.user.id;

  const { error: userErr } = await admin
    .from("users")
    .insert({
      id: userId, role, display_name: displayName, display_name_en: displayNameEn || null,
      zone_sides: role === "manager" ? zoneSides : null,
    });

  if (userErr) {
    console.error("users insert error:", userErr);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  // A supervisor can also do field work, and every log needs a workers row.
  const { error: workerErr } = await admin.from("workers")
    .insert({ worker_id: userId, language: "th", assigned_zones: [], trust_tier: "trusted" });
  if (workerErr) {
    console.error("supervisor workers insert error:", workerErr);
    await admin.from("users").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  return NextResponse.json({ manager: { id: userId, role, displayName, username, email, password } });
}
