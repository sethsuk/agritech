import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";

/**
 * GET /api/manager/bloom — the Bloom page (042 bloom_progress): per zone side, how many trees
 * and ribbon groups are at each stage of the bloom → harvest guide, trees with no first bloom
 * this season, and the expected harvest dates. Scoped to the supervisor's zones.
 */
export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope } = gate;
  const [progress, stages] = await Promise.all([
    admin.rpc("bloom_progress", { p_sides: scope }),
    // The stage names and order, for the bars' labels (seed 06).
    admin.from("growth_stages").select("stage_id, sort, level, icon, name_th, name_my, name_en").eq("active", true).order("sort"),
  ]);
  if (progress.error || stages.error) {
    console.error("bloom_progress failed:", progress.error ?? stages.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ sides: progress.data ?? [], stages: stages.data ?? [] });
}
