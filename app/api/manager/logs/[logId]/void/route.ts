import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { itemInScope } from "@/lib/auth/scope";
import { voidLog } from "@/lib/server/amendLog";

// POST /api/manager/logs/:logId/void — a manager/owner retracts ANY record, any day.
export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { logId } = await ctx.params;
  if (!(await itemInScope(gate.admin, "task_logs", logId, gate.scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return voidLog(request, logId, { admin: gate.admin, userId: gate.userId, staff: true });
}
