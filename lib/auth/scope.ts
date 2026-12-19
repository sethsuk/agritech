import { parseZoneKey, zoneKey } from "@/lib/treeId";

/**
 * A supervisor's zone scope (owner, Dec 2026): every supervisor screen and API shows only
 * the zone sides in `scope` (users.zone_sides, 039). `null` = the whole farm (owners,
 * admins); `[]` = nothing (a supervisor whose zones aren't set yet). The gate hands it out
 * as `gate.scope` (lib/auth/gate.ts); SQL readers take the same list as `p_sides`.
 *
 * Out-of-scope items fetched by id answer 404 `not_found`, never 403 — a supervisor can't
 * probe what exists in another zone.
 */
export type Scope = string[] | null;

/** Whether a row's zone side is in scope. A row with no zone (an alert with no tree) is
 *  only visible to the whole-farm view. */
export function inScope(row: { zone?: string | null; side?: string | null } | null | undefined, scope: Scope): boolean {
  if (scope === null) return true;
  if (!row?.zone) return false;
  return scope.includes(zoneKey(row.zone, row.side ?? ""));
}

/**
 * A PostgREST `.or()` filter matching the scope's zone sides, e.g.
 * `and(zone.eq.A,side.eq.L),and(zone.eq.D,side.eq.)` (`side.eq.` = the empty side of
 * zones B/C/D). `null` when nothing can match (empty scope). Columns may be prefixed for
 * an embedded resource's `.or(…, { referencedTable })`.
 */
export function scopeOrFilter(scope: string[], cols = { zone: "zone", side: "side" }): string | null {
  const terms = scope.flatMap((k) => {
    const z = parseZoneKey(k);
    return z ? [`and(${cols.zone}.eq.${z.zone},${cols.side}.eq.${z.side})`] : [];
  });
  return terms.length ? terms.join(",") : null;
}

interface Filterable<Q> {
  or(filters: string): Q;
  in(column: string, values: readonly string[]): Q;
}

/**
 * Limit a Supabase query on a table/view with `zone` + `side` columns to the scope.
 * Whole farm → unchanged; empty scope → matches nothing.
 */
export function withScope<Q>(q: Q, scope: Scope): Q {
  if (scope === null) return q;
  const f = scopeOrFilter(scope);
  const fq = q as unknown as Filterable<Q>;
  return f ? fq.or(f) : fq.in("zone", []);
}

type Admin = ReturnType<typeof import("@/lib/supabase/admin").createAdminClient>;

/** Whether a tree is in scope (one lookup; whole farm → true without one). */
export async function treeInScope(admin: Admin, treeId: string | null | undefined, scope: Scope): Promise<boolean> {
  if (scope === null) return true;
  if (!treeId) return false;
  const { data } = await admin.from("trees").select("zone, side").eq("tree_id", treeId).maybeSingle();
  return inScope(data, scope);
}

/** The tree-owning tables an id route may look up, and their id column. */
const ID_COLUMN = {
  task_logs: "log_id",
  problem_cases: "case_id",
  care_plans: "plan_id",
  sets: "set_id",
  alerts: "alert_id",
} as const;

interface TreeIdLookup {
  select(cols: "tree_id"): { eq(col: string, v: string): { maybeSingle(): PromiseLike<{ data: { tree_id: string | null } | null }> } };
}

/**
 * Whether the item `id` in `table` sits on a tree in scope — for routes that take an id
 * (a case, log, plan, set, alert). Whole farm → true without a lookup. Answer 404 when false.
 */
export async function itemInScope(admin: Admin, table: keyof typeof ID_COLUMN, id: string, scope: Scope): Promise<boolean> {
  if (scope === null) return true;
  const { data } = await (admin.from(table) as unknown as TreeIdLookup).select("tree_id").eq(ID_COLUMN[table], id).maybeSingle();
  return treeInScope(admin, data?.tree_id, scope);
}
