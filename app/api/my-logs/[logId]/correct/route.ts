import { requireFieldWork } from "@/lib/auth/gate";
import { correctLog } from "@/lib/server/amendLog";

// POST /api/my-logs/:logId/correct — a worker fixes their OWN record, on the Bangkok day
// they logged it (correction_window_closed after that: a manager can still change it).
// Appends a correction row; see lib/server/amendLog.ts.
export async function POST(request: Request, ctx: { params: Promise<{ logId: string }> }) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  return correctLog(request, (await ctx.params).logId, { admin: gate.admin, userId: gate.userId, staff: false });
}
