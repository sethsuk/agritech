import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { STALE_TREE_DAYS } from "@/lib/server/config";
import { rangeStart } from "@/lib/time";
import { inScope } from "@/lib/auth/scope";

/**
 * GET /api/manager/overview
 *
 * The whole dashboard in ONE database round trip (the dashboard_snapshot RPC): log
 * counts and fruit-by-grade pre-grouped by every (zone, side) × every Bangkok calendar
 * range, plus open alerts, stale trees, overdue sets and recent logs. The client picks
 * the zone/range locally — switching filters makes no further requests.
 *
 * It replaces a route that re-ran ~9 queries over ~5 sequential round trips on every
 * filter click and summed fruit in JS (silently capped at 1000 rows).
 *
 * A supervisor gets only their zones (`p_sides` = gate.scope; lib/auth/scope.ts).
 */


export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;

  const [snap, fresh, growth, inbox] = await Promise.all([
    gate.admin.rpc("dashboard_snapshot", { p_stale_days: STALE_TREE_DAYS, p_sides: gate.scope }),
    // Problems reported today and still live, for the "new today" tile (farm, Dec 2026). A
    // handful of rows by date; loading the whole Problems list here doubled the dashboard's
    // database work (and timed out on the dev project).
    gate.admin.from("problem_cases").select("trees(zone, side)")
      .in("status", ["open", "ready_to_close"]).gte("opened_at", rangeStart("today")!.toISOString())
      .returns<{ trees: { zone: string; side: string } | null }[]>(),
    // Trees the bloom → harvest guide says to go and look at (041), for a "trees to check"
    // link. Only open seasons and open ribbon groups are in growth_targets: a few rows.
    gate.admin.from("growth_targets").select("tree_id").eq("nudge", true).returns<{ tree_id: string }[]>(),
    // Worker reports waiting for a supervisor to sort them (042): the "new reports" tile.
    gate.admin.from("problem_report_inbox").select("zone, side").returns<{ zone: string; side: string }[]>(),
  ]);
  if (snap.error || fresh.error || growth.error || inbox.error) {
    console.error("dashboard_snapshot failed:", snap.error ?? fresh.error ?? growth.error ?? inbox.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  const newProblems = (fresh.data ?? []).flatMap((r) => (r.trees && inScope(r.trees, gate.scope) ? [r.trees] : []));
  const growthIds = [...new Set((growth.data ?? []).map((g) => g.tree_id))];
  const { data: growthTrees } = growthIds.length
    ? await gate.admin.from("trees").select("zone, side").in("tree_id", growthIds).eq("status", "active")
        .returns<{ zone: string; side: string }[]>()
    : { data: [] };
  const treesToCheck = (growthTrees ?? []).filter((tr) => inScope(tr, gate.scope));
  const newReports = (inbox.data ?? []).filter((r) => inScope(r, gate.scope));
  return NextResponse.json({ ...(snap.data as Record<string, unknown>), newProblems, treesToCheck, newReports });
}
