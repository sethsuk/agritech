import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner } from "@/lib/auth/gate";

// PATCH /api/owner/managers/:userId — deactivate/reactivate a manager account. Owner only.

const PatchSchema = z.object({
  active: z.boolean(),
});

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ userId: string }> },
) {
  const { userId } = await ctx.params;

  const gate = await requireOwner();
  if (!gate.ok) return gate.response;
  const { admin } = gate;

  const body = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Only ever touch manager accounts through this endpoint — never an owner (including
  // the caller themselves), even if someone guesses another owner's id.
  const { data: target } = await admin.from("users").select("role").eq("id", userId).single();
  if (!target || target.role !== "manager") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { active } = parsed.data;
  const { error: banErr } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: active ? "none" : "876000h",
  });
  if (banErr) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  // The ban stops sign-in; the field-work row's flag keeps a deactivated supervisor out of the
  // assign pickers and worker lists, which filter on workers.active (staff sign-in ignores it).
  const { error: wErr } = await admin.from("workers").update({ active }).eq("worker_id", userId);
  if (wErr) {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
