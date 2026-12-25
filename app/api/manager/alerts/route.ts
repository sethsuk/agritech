import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/gate";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { scopeOrFilter, treeInScope } from "@/lib/auth/scope";

// GET /api/manager/alerts — every active alert plus the most recent closed ones, in one
// response. The page filters by status client-side, so switching tabs needs no request.
// PATCH /api/manager/alerts — resolve, dismiss, or REOPEN an alert.
//
// Nobody but an owner decides a fraud alert about their OWN work (`own_alert`): supervisors
// log field work too, and dismissing your own "wrong QR" alert would erase the evidence
// (the same rule as voiding, which keeps fraud alerts). Rows say so with `own`.

const CLOSED_LIMIT = 300;

// task_logs(case_id): a problem alert links to its case page rather than the log; a new
// report's alert (no case yet, 042) links to its sorting page. Its review = already sorted.
const SELECT = "*, trees(tree_id, zone, side), workers(worker_id, users!worker_id(display_name, display_name_en)), task_logs(case_id, problem_report_reviews(report_log_id))";
// The same, inner-joined on the tree — for a supervisor's zone filter on the tree.
const SELECT_IN_TREES = "*, trees!inner(tree_id, zone, side), workers(worker_id, users!worker_id(display_name, display_name_en)), task_logs(case_id, problem_report_reviews(report_log_id))";

export async function GET() {
  const gate = await requireStaff();
  if (!gate.ok) return gate.response;
  const { admin, scope, userId, role } = gate;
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
  type Row = { status: string; category: string; worker_id: string | null; task_logs: { case_id: string | null } | null };
  const alerts = ([...(active.data ?? []), ...(closed.data ?? [])] as unknown as Row[])
    .map((a) => ({ ...a, own: isOwnFraudAlert(a, userId, role) }));
  return NextResponse.json({ alerts });
}

/** A fraud alert about the caller's own work — only an owner (nobody above them) decides it. */
function isOwnFraudAlert(a: { category: string; worker_id: string | null }, userId: string, role: string): boolean {
  return role !== "owner" && a.category === "fraud_signal" && a.worker_id === userId;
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
  const { admin, userId, role, scope } = gate;

  const body = await request.json().catch(() => null);
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { alertId, status, notes } = parsed.data;
  const { data: a } = await admin.from("alerts").select("tree_id, category, worker_id, subtype, triggered_by_log_id").eq("alert_id", alertId).maybeSingle();
  if (!a || !(await treeInScope(admin, a.tree_id, scope))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (isOwnFraudAlert(a, userId, role)) return NextResponse.json({ error: "own_alert" }, { status: 403 });

  // A "new report" alert is about identifying the report: once that's done (sorted, or a pre-042
  // report that opened its problem itself) reopening it would only put a finished job back in the bell.
  if ((status === "open" || status === "reviewed") && a.subtype === "problem_reported" && a.triggered_by_log_id) {
    const [log, review] = await Promise.all([
      admin.from("task_logs").select("case_id").eq("log_id", a.triggered_by_log_id).maybeSingle(),
      admin.from("problem_report_reviews").select("report_log_id").eq("report_log_id", a.triggered_by_log_id).maybeSingle(),
    ]);
    if (log.error || review.error) return NextResponse.json({ error: "server_error" }, { status: 500 });
    if (log.data?.case_id || review.data) return NextResponse.json({ error: "report_already_sorted" }, { status: 409 });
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
