import { requireStaff } from "@/lib/auth/gate";
import { voidLog } from "@/lib/server/amendLog";

// POST /api/manager/logs/:logId/void — a manager/owner retracts ANY record, any day.
export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  return voidLog(request, (await ctx.params).logId, { admin: gate.admin, userId: gate.userId, staff: true });
}
