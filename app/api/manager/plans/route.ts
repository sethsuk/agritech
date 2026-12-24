import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { inScope, treeInScope, withScope } from "@/lib/auth/scope";
import { isRealDate } from "@/lib/time";
import type { CarePlanState } from "@/types/database";

/**
 * GET /api/manager/plans — every open care plan (030) with its derived day, group and
 * progress (care_plan_state). The page filters zone / overdue / due-for-approval in memory.
 * A supervisor gets only their zones (gate.scope).
 */
export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin } = gate;
  const { data, error } = await fetchAll<CarePlanState>((from, to) =>
    withScope(admin.from("care_plan_state").select("*").eq("status", "open"), gate.scope)
      .order("day0").order("tree_id").range(from, to).returns<CarePlanState[]>());
  if (error) {
    console.error("plans load failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ plans: data });
}

const StartSchema = z.object({
  planType: z.string().default("post_harvest"),
  // A real calendar date — "2026-02-30" passes the shape but made the RPC fail with a 500.
  day0: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate),
  treeId: z.string().max(64).optional(),
  zone: z.string().max(4).optional(),
  side: z.enum(["L", "R", "N", ""]).optional(),
  /** Replace a tree's open plan of this type (it is closed as superseded). */
  replace: z.boolean().default(false),
}).refine((b) => !!b.treeId !== !!b.zone, { message: "one of treeId / zone" });

const ERROR_STATUS: Record<string, number> = { invalid_plan_type: 422, invalid_day0: 422, tree_not_found: 404, bad_request: 400 };

/**
 * POST /api/manager/plans — a supervisor starts a plan for one tree or a whole zone side
 * (manager_start_care_plan). Plans normally start by themselves from a tree's last harvest;
 * this is for trees picked without a harvest log. Returns { started, skipped }.
 */
export async function POST(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const parsed = StartSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const b = parsed.data;
  // A supervisor starts plans only in their zones (out of scope reads as not found).
  const allowed = b.treeId
    ? await treeInScope(admin, b.treeId.toUpperCase(), gate.scope)
    : inScope({ zone: b.zone, side: b.side ?? "" }, gate.scope);
  if (!allowed) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  const { data, error } = await admin.rpc("manager_start_care_plan", {
    p_actor: userId, p_type: b.planType, p_day0: b.day0,
    p_tree: b.treeId?.toUpperCase() ?? null, p_zone: b.zone ?? null, p_side: b.zone ? b.side ?? null : null,
    p_replace: b.replace,
  });
  if (error || !data) {
    console.error("manager_start_care_plan failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: ERROR_STATUS[data.error] ?? 422 });
  return NextResponse.json(data);
}
