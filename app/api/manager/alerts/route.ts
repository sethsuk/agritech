import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { scopeOrFilter, treeInScope } from "@/lib/auth/scope";
import { isUnassigned } from "@/lib/derived/problemOwners";
import type { createAdminClient } from "@/lib/supabase/admin";

// GET /api/manager/alerts — every active alert plus the most recent closed ones, in one
// response. The page filters by status client-side, so switching tabs needs no request.
// PATCH /api/manager/alerts — resolve, dismiss, or REOPEN an alert.

const CLOSED_LIMIT = 300;

// task_logs(case_id): a problem alert links to its case page rather than the log.
const SELECT = "*, trees(tree_id, zone, side), workers(worker_id, users!worker_id(display_name, display_name_en)), task_logs(case_id)";
// The same, inner-joined on the tree — for a supervisor's zone filter on the tree.
const SELECT_IN_TREES = "*, trees!inner(tree_id, zone, side), workers(worker_id, users!worker_id(display_name, display_name_en)), task_logs(case_id)";

export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope } = gate;
  // A supervisor sees only alerts on trees in their zones (an inner join on the tree);
  // alerts with no tree reach the whole-farm view only.
  const filter = scope === null ? null : scopeOrFilter(scope, { zone: "zone", side: "side" });
  if (scope !== null && !filter) return NextResponse.json({ alerts: [] });
  const plain = () => admin.from("alerts").select(SELECT);
  const base = (): ReturnType<typeof plain> => filter
    ? admin.from("alerts").select(SELECT_IN_TREES).or(filter, { referencedTable: "trees" }) as unknown as ReturnType<typeof plain>
    : plain();

  const [active, closed] = await Promise.all([
    // Every active alert — paged past PostgREST's 1000-row cap.
    fetchAll((from, to) => base().in("status", ["open", "reviewed"])
      .order("created_at", { ascending: false }).order("alert_id").range(from, to)),
    base().in("status", ["resolved", "dismissed"])
      .order("resolution_resolved_at", { ascending: false, nullsFirst: false })
      .limit(CLOSED_LIMIT),
  ]);
  if (active.error || closed.error) {
    console.error("alerts load failed:", active.error ?? closed.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  // types/database.ts doesn't declare the alerts → task_logs relation; the embed is real.
  type Row = { status: string; task_logs: { case_id: string | null } | null };
  const alerts = [...(active.data ?? []), ...(closed.data ?? [])] as unknown as Row[];
  const unassigned = await unassignedCases(admin, alerts);
  if (unassigned === null) return NextResponse.json({ error: "server_error" }, { status: 500 });
  return NextResponse.json({
    alerts: alerts.map((a) => ({ ...a, case_unassigned: !!a.task_logs?.case_id && unassigned.has(a.task_logs.case_id) })),
  });
}

/**
 * Owner (Dec 2026): a problem alert whose case is still live and has nobody assigned gets a
 * badge, so a supervisor or admin knows to assign it. Only active alerts' cases are checked
 * (the badge shows on the Open tab). Same rule as the Problems list's `isUnassigned`.
 */
async function unassignedCases(
  admin: ReturnType<typeof createAdminClient>,
  alerts: { status: string; task_logs: { case_id: string | null } | null }[],
): Promise<Set<string> | null> {
  const ids = [...new Set(alerts
    .filter((a) => a.status === "open" || a.status === "reviewed")
    .map((a) => a.task_logs?.case_id)
    .filter((id): id is string => !!id))];
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const [cases, assigned] = await Promise.all([
      admin.from("problem_cases").select("case_id, status").in("case_id", chunk),
      admin.from("problem_case_assignments").select("case_id").in("case_id", chunk),
    ]);
    if (cases.error || assigned.error) {
      console.error("alerts: case assignment lookup failed:", cases.error ?? assigned.error);
      return null;
    }
    const has = new Set((assigned.data ?? []).map((r) => r.case_id));
    for (const c of cases.data ?? []) {
      if (isUnassigned({ status: c.status, assignee: has.has(c.case_id) ? ({} as never) : null })) out.add(c.case_id);
    }
  }
  return out;
}

const PatchSchema = z.object({
  alertId: z.string().uuid(),
  // "reviewed" is accepted so Undo can restore an alert to exactly its previous status.
  status: z.enum(["open", "reviewed", "resolved", "dismissed"]),
  notes: z.string().trim().max(500).optional(),
});

export async function PATCH(request: Request) {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, userId, scope } = gate;

  const body = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { alertId, status, notes } = parsed.data;
  if (scope !== null) {
    const { data: a } = await admin.from("alerts").select("tree_id").eq("alert_id", alertId).maybeSingle();
    if (!a || !(await treeInScope(admin, a.tree_id, scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Reopening clears the resolution so the alert reads as genuinely open again.
  const update = status === "open" || status === "reviewed"
    ? {
        status,
        resolution_action_taken: null,
        resolution_resolved_by: null,
        resolution_resolved_at: null,
        resolution_notes: null,
      }
    : {
        status,
        resolution_action_taken: status,
        resolution_resolved_by: userId,
        resolution_resolved_at: new Date().toISOString(),
        resolution_notes: notes || null,
      };

  const { data: updated, error } = await admin
    .from("alerts")
    .update(update)
    .eq("alert_id", alertId)
    .select(SELECT)
    .maybeSingle();

  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ alert: updated });
}
