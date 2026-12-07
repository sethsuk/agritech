import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";

/** DELETE /api/manager/plans/:planId — a supervisor cancels an open plan; its logs stay. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ planId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const { planId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(planId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data, error } = await admin.rpc("manager_cancel_care_plan", { p_plan: planId, p_actor: userId });
  if (error || !data) {
    console.error("manager_cancel_care_plan failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: data.error === "not_found" ? 404 : 409 });
  return NextResponse.json(data);
}
