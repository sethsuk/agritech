import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { withScope } from "@/lib/auth/scope";

const CLOSED_LIMIT = 200;

/**
 * GET /api/manager/problems — every live problem case (open or waiting to close) with its
 * to-do summary (problem_case_list, 025), plus the most recently closed ones. The page
 * filters zone / group / severity / status client-side, so switching filters needs no request.
 * A supervisor gets only their zones (gate.scope).
 */
export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope } = gate;

  const [live, closed] = await Promise.all([
    fetchAll((from, to) => withScope(admin.from("problem_case_list").select("*").in("status", ["open", "ready_to_close"]), scope)
      .order("opened_at", { ascending: false }).order("case_id").range(from, to)),
    withScope(admin.from("problem_case_list").select("*").eq("status", "closed"), scope)
      .order("closed_at", { ascending: false }).limit(CLOSED_LIMIT),
  ]);
  if (live.error || closed.error) {
    console.error("problems load failed:", live.error ?? closed.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  // Cases more than one worker reported (035): "reported by 2" on the list. Only live ones.
  const { data: multi, error: repErr } = await admin.from("problem_case_reporters").select("case_id, report_count").gt("report_count", 1);
  if (repErr) console.error("problem reporters load failed:", repErr);
  const counts = new Map((multi ?? []).map((r) => [r.case_id as string, r.report_count as number]));
  const withCount = <T extends { case_id: string }>(rows: T[]) => rows.map((r) => ({ ...r, report_count: counts.get(r.case_id) ?? 1 }));
  return NextResponse.json({ cases: [...withCount(live.data ?? []), ...withCount(closed.data ?? [])] });
}
