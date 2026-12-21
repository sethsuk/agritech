import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";

// POST /api/manager/sets/:setId/action  { action: "approve_harvest" | "not_yet", note? }
// The supervisor's maturity call on one ribbon group (041): approve its harvest, or "not yet"
// (it stays at "looks mature"). Guidance only — the harvest form isn't locked by it. Audited
// in set_actions; the group's stage moves with it (growth_stage_events).

const Body = z.object({ action: z.enum(["approve_harvest", "not_yet"]), note: z.string().max(500).optional() });

const STATUS: Record<string, number> = { not_found: 404, set_not_open: 409, bad_request: 400, forbidden: 403 };

export async function POST(request: Request, ctx: { params: Promise<{ setId: string }> }) {
  const { setId } = await ctx.params;
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  if (!/^[0-9a-f-]{36}$/i.test(setId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!(await itemInScope(gate.admin, "sets", setId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { data, error } = await gate.admin.rpc("manager_set_action", {
    p_set: setId, p_actor: gate.userId, p_action: parsed.data.action, p_note: parsed.data.note ?? null,
  });
  if (error || !data) {
    console.error("manager_set_action failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: STATUS[data.error] ?? 422 });
  return NextResponse.json(data);
}
