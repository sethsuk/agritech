import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { STALE_TREE_DAYS } from "@/lib/server/config";
import { zoneKey } from "@/lib/treeId";
import { withScope } from "@/lib/auth/scope";

// GET /api/manager/farm-config — the small, slow-changing facts the Trees and Logs pages
// need (the zone list, the "not checked recently" threshold). They used to load the whole
// dashboard snapshot for just these two values. A supervisor gets only their zones.
export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;

  const rows = await fetchAll((from, to) =>
    withScope(gate.admin.from("trees").select("zone, side").eq("status", "active"), gate.scope).order("tree_id").range(from, to));
  if (rows.error) {
    console.error("farm-config failed:", rows.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  const zones = [...new Set((rows.data as { zone: string; side: string }[]).map((r) => zoneKey(r.zone, r.side)))].sort();
  return NextResponse.json({ zones, staleDays: STALE_TREE_DAYS });
}
