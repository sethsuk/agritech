import { requireStaff } from "@/lib/auth/gate";
import { correctLog } from "@/lib/server/amendLog";

// POST /api/manager/logs/:logId/correct — a manager/owner fixes ANY record, any day.
// The correction stays the worker's record; amended_by names the manager.
export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  return correctLog(request, (await ctx.params).logId, { admin: gate.admin, userId: gate.userId, staff: true });
}
