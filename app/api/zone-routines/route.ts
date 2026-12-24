import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";
import { inScope } from "@/lib/auth/scope";
import { todayBkk } from "@/lib/time";
import type { Side } from "@/lib/treeId";

const BodySchema = z.object({
  zone: z.string().regex(/^[A-Z]{1,3}$/),
  side: z.enum(["L", "R", "N", ""]),
  routine: z.literal("watering"),
  durationMinutes: z.number().int().min(0).max(600).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

/**
 * POST /api/zone-routines — log today's watering for one zone side.
 *
 * Zone work has no tree or QR, so it isn't a task_log (024 zone_routine_logs). One row per
 * zone side per Bangkok day: the first worker to log it wins; a second attempt gets
 * `routine_already_done` with who did it, instead of a duplicate.
 * DELETE undoes today's log (a mis-tap would otherwise hide that zone's watering from
 * everyone for the rest of the day) — by whoever logged it, or a supervisor/owner.
 */
export async function POST(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { zone, routine, durationMinutes, note } = parsed.data;
  const side: Side = parsed.data.side;

  const { count } = await admin.from("trees").select("tree_id", { count: "exact", head: true })
    .eq("zone", zone).eq("side", side).eq("status", "active");
  if (!count) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const day = todayBkk();
  const { data, error } = await admin.from("zone_routine_logs")
    .insert({ zone, side, routine, day, worker_id: userId, duration_minutes: durationMinutes ?? null, note: note || null })
    .select("routine_log_id").maybeSingle();

  if (error?.code === "23505") {
    const { data: existing } = await admin.from("zone_todos").select("done_by_name")
      .eq("zone", zone).eq("side", side).maybeSingle<{ done_by_name: string | null }>();
    return NextResponse.json({ error: "routine_already_done", name: existing?.done_by_name ?? "—" }, { status: 409 });
  }
  if (error || !data) {
    console.error("zone routine insert failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ routineLogId: data.routine_log_id });
}

const UndoSchema = z.object({
  zone: z.string().regex(/^[A-Z]{1,3}$/),
  side: z.enum(["L", "R", "N", ""]),
  routine: z.literal("watering"),
});

export async function DELETE(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId, role, scope } = gate;

  const parsed = UndoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { zone, side, routine } = parsed.data;

  let query = admin.from("zone_routine_logs").delete()
    .eq("zone", zone).eq("side", side).eq("routine", routine).eq("day", todayBkk());
  // Staff undo anyone's watering in their zones; elsewhere (and workers) only their own.
  if (role === "worker" || !inScope({ zone, side }, scope)) query = query.eq("worker_id", userId);
  const { data, error } = await query.select("routine_log_id");
  if (error) {
    console.error("zone routine undo failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (!data?.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
