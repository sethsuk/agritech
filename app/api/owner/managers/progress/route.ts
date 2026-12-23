import { NextResponse } from "next/server";
import { requireAccountAdmin } from "@/lib/auth/gate";

/**
 * GET /api/owner/managers/progress — the Staff page's problem progress (owners and admins,
 * 042 zone_problem_progress): one row per zone side — live problems, reports waiting to be
 * sorted, overdue visits, plan steps on time / late and problems closed in the last 30 days.
 * The page adds the rows up over each supervisor's zones.
 */
export async function GET() {
  const gate = await requireAccountAdmin();
  if (!gate.ok) return gate.response;
  const { data, error } = await gate.admin.from("zone_problem_progress")
    .select("zone, side, live, new_reports, overdue_visits, on_time_30d, late_30d, closed_30d");
  if (error) {
    console.error("zone_problem_progress failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ zones: data ?? [] });
}
