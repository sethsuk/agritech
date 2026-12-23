import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { withScope } from "@/lib/auth/scope";
import { fetchAll } from "@/lib/supabase/fetchAll";
import type { ProblemReportInboxRow } from "@/types/database";

/**
 * GET /api/manager/problems/reports — workers' problem reports waiting for a supervisor to
 * sort them into problems (042 problem_report_inbox), newest first. Scoped to the
 * supervisor's zones.
 */
export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope } = gate;
  const { data, error } = await fetchAll<ProblemReportInboxRow>((from, to) =>
    withScope(admin.from("problem_report_inbox").select("*"), scope)
      .order("submitted_at", { ascending: false }).order("log_id").range(from, to).returns<ProblemReportInboxRow[]>());
  if (error) {
    console.error("report inbox load failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ reports: data ?? [] });
}
