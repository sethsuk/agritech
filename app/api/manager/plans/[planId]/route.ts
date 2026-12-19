import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";

/** DELETE /api/manager/plans/:planId — a supervisor cancels an open plan; its logs stay. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ planId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const { planId } = await ctx.params;
  if (!(await itemInScope(admin, "care_plans", planId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(planId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data, error } = await admin.rpc("manager_cancel_care_plan", { p_plan: planId, p_actor: userId });
  if (error || !data) {
    console.error("manager_cancel_care_plan failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: data.error === "not_found" ? 404 : 409 });
  return NextResponse.json(data);
}

const ActionSchema = z.object({
  stepId: z.string().max(20),
  action: z.enum(["confirm_clear", "reject_clear"]),
  note: z.string().max(1000).optional(),
});

/**
 * PATCH /api/manager/plans/:planId — confirm (confirm_clear) or reject (reject_clear: spray
 * again, due today) a worker's "gone" on a repeating step (PH-08).
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ planId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const { planId } = await ctx.params;
  if (!(await itemInScope(admin, "care_plans", planId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(planId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { data, error } = await admin.rpc("manager_care_step_action", {
    p_plan: planId, p_step: parsed.data.stepId, p_actor: userId, p_action: parsed.data.action, p_note: parsed.data.note ?? null,
  });
  if (error || !data) {
    console.error("manager_care_step_action failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: data.error === "bad_request" ? 400 : 409 });
  return NextResponse.json(data);
}
