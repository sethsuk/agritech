import { NextResponse } from "next/server";
import { requireFieldWork } from "@/lib/auth/gate";

/**
 * DELETE /api/zone-sprays/:sprayId — void a zone spray (a mistake) and the treatments it
 * logged (void_zone_spray). The logger on the same Bangkok day, or a supervisor/owner.
 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ sprayId: string }> }) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId, role } = gate;
  const { sprayId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(sprayId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data, error } = await admin.rpc("void_zone_spray", {
    p_spray: sprayId, p_actor: userId, p_staff: role !== "worker", p_reason: "zone spray undone",
  });
  if (error || !data) {
    console.error("void_zone_spray failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) {
    const status = data.error === "not_found" ? 404 : data.error === "correction_window_closed" ? 403 : 409;
    return NextResponse.json(data, { status });
  }
  return NextResponse.json(data);
}
