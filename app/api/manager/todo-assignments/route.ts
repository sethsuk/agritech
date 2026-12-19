import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { inScope } from "@/lib/auth/scope";
import { canAssignTo } from "@/lib/auth/hierarchy";

// To-dos are open to every worker; a manager may assign one, and it then tops that worker's
// /today list. Keys are zone watering to-dos' keys (zone_todos todo_key). A problem's to-dos
// are assigned as a whole case instead (problems/:caseId/assignee, 036).
const KEY = z.string().regex(/^zone:[A-Z]{1,3}:[LRN]?:watering:\d{4}-\d{2}-\d{2}$/);
/** The zone side a key is about ("zone:A:L:watering:…" → { zone A, side L }). */
const keyZone = (key: string) => { const [, zone, side] = key.split(":"); return { zone, side }; };

/** PUT /api/manager/todo-assignments { todoKey, workerId } — assign (or re-assign). */
export async function PUT(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const parsed = z.object({ todoKey: KEY, workerId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { todoKey, workerId } = parsed.data;
  if (!inScope(keyZone(todoKey), gate.scope)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { data: worker } = await admin.from("workers").select("active, supervisor_id").eq("worker_id", workerId).maybeSingle();
  if (!worker?.active) return NextResponse.json({ error: "worker_not_found" }, { status: 404 });
  if (!canAssignTo({ userId, role: gate.role }, { workerId, supervisorId: worker.supervisor_id })) {
    return NextResponse.json({ error: "not_your_team" }, { status: 403 });
  }

  const { error } = await admin.from("todo_assignments")
    .upsert({ todo_key: todoKey, worker_id: workerId, assigned_by: userId, assigned_at: new Date().toISOString() });
  if (error) {
    console.error("assign failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ todoKey, workerId });
}

/** DELETE /api/manager/todo-assignments { todoKey } — back to "anyone can do it". */
export async function DELETE(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const parsed = z.object({ todoKey: KEY }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!inScope(keyZone(parsed.data.todoKey), gate.scope)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { error } = await gate.admin.from("todo_assignments").delete().eq("todo_key", parsed.data.todoKey);
  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  return NextResponse.json({ todoKey: parsed.data.todoKey });
}
