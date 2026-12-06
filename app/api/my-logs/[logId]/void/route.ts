import { requireFieldWork } from "@/lib/auth/gate";
import { voidLog } from "@/lib/server/amendLog";

// POST /api/my-logs/:logId/void — a worker retracts their OWN record, on the Bangkok day
// they logged it. Appends a void row (never deletes); refuses a bloom whose set already
// has fruit checks/harvests; keeps fraud and tier-1 alerts. See lib/server/amendLog.ts.
export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  return voidLog(request, (await ctx.params).logId, { admin: gate.admin, userId: gate.userId, staff: false });
}
