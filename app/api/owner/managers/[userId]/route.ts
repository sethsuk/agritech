import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAccountAdmin } from "@/lib/auth/gate";
import { canChangeRole, canEditAccount } from "@/lib/auth/hierarchy";
import { ZoneSidesSchema } from "@/lib/server/staff";
import type { DbUser } from "@/types/database";

// PATCH /api/owner/managers/:userId — the Staff page's edits to an admin or supervisor:
//   active     deactivate / reactivate (bans the auth user; history is kept)
//   role       admin ⇄ supervisor — owners only
//   zoneSides  a supervisor's zones (what their screens show; lib/auth/scope.ts)
// Owners and admins; who may edit whom is lib/auth/hierarchy.ts (never an owner).

const PatchSchema = z.object({
  active: z.boolean().optional(),
  role: z.enum(["admin", "manager"]).optional(),
  zoneSides: ZoneSidesSchema.optional(),
}).refine((b) => b.active !== undefined || b.role !== undefined || b.zoneSides !== undefined);

export async function PATCH(request: Request, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  if (!z.string().uuid().safeParse(userId).success) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const gate = await requireAccountAdmin();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const parsed = PatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { active, role, zoneSides } = parsed.data;

  // Only admin and supervisor accounts, and only those the caller may edit — never an
  // owner (including the caller), even if someone guesses another owner's id.
  const { data: target } = await admin.from("users").select("role").eq("id", userId).maybeSingle<Pick<DbUser, "role">>();
  const actor = { userId: gate.userId, role: gate.role };
  if (!target || (target.role !== "manager" && target.role !== "admin")
      || !canEditAccount(actor, { id: userId, role: target.role, supervisorId: null })) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (role !== undefined && role !== target.role && !canChangeRole(actor)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (role !== undefined || zoneSides !== undefined) {
    const update: Partial<DbUser> = {};
    if (role !== undefined) update.role = role;
    if (zoneSides !== undefined) update.zone_sides = zoneSides;
    const { error } = await admin.from("users").update(update).eq("id", userId);
    if (error) {
      console.error("staff update failed:", error);
      return NextResponse.json({ error: "server_error" }, { status: 500 });
    }
  }

  if (active !== undefined) {
    const { error: banErr } = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
    if (banErr) return NextResponse.json({ error: "server_error" }, { status: 500 });
    // The ban stops sign-in; the field-work row's flag keeps a deactivated supervisor out of
    // the assign pickers and worker lists, which filter on workers.active.
    const { error: wErr } = await admin.from("workers").update({ active }).eq("worker_id", userId);
    if (wErr) return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
