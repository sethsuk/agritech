import { cache } from "react";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/types/database";
import { personName } from "@/lib/personName";

/**
 * Authorization for API routes and server components — the one implementation.
 *
 * Every API route uses the service-role client, which bypasses RLS completely, so the
 * role check here is the ONLY thing between a logged-in worker and the manager dataset
 * (a missing check once let workers read and dismiss fraud alerts about themselves).
 * There used to be three near-identical copies of this lookup (requireStaff,
 * requireOwner, requireWorker) plus an inline copy in five routes.
 *
 * Usage in a route handler:
 *   const gate = await requireStaff();
 *   if (!gate.ok) return gate.response;
 *   const { admin, userId } = gate;
 */

type Admin = ReturnType<typeof createAdminClient>;

export interface Session {
  userId: string;
  role: UserRole;
  displayName: string;
  /** False once the account is deactivated (workers.active, set for staff too). */
  active: boolean;
  /**
   * The zone sides (zoneKey: "AL", "D", …) this person's supervisor screens are limited to:
   * null = the whole farm (owners, admins); a supervisor gets their users.zone_sides (039),
   * [] when none are set — they see nothing until an admin sets them. See lib/auth/scope.ts.
   */
  scope: string[] | null;
}

export type Gate =
  | { ok: true; userId: string; role: UserRole; admin: Admin; scope: string[] | null }
  | { ok: false; response: NextResponse };

/** Supervisors, admins and owners — everyone but workers. The one place this is written down. */
export function isStaff(role: UserRole | null | undefined): boolean {
  return !!role && role !== "worker";
}

export { isAccountAdmin } from "@/lib/auth/hierarchy";

/** The supervisor-screen scope for a role: null (whole farm) unless a supervisor. */
export function scopeFor(role: UserRole, zoneSides: string[] | null | undefined): string[] | null {
  return role === "manager" ? zoneSides ?? [] : null;
}

/**
 * The signed-in user, or null. Wrapped in React `cache()` so a layout and the page it
 * wraps share one lookup per request instead of each doing a session check + a role query.
 *
 * getClaims verifies the login token locally (both projects sign with ES256 keys), so this
 * costs one database query, not an Auth round trip as well (getUser). The token can't say
 * whether the account was deactivated since it was issued; `workers.active` does — every
 * account has a workers row (027) and every deactivation sets it alongside the ban
 * (owner/managers, manager/workers, scripts/set-hierarchy.ts).
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("users")
    .select("role, display_name, display_name_en, zone_sides, workers!worker_id(active)")
    .eq("id", userId)
    .maybeSingle<{
      role: UserRole; display_name: string; display_name_en: string | null; zone_sides: string[] | null;
      workers: { active: boolean } | null;
    }>();
  if (!profile) return null;

  // A deactivation bans the auth user, but an already-issued token outlives the ban until it
  // expires — workers.active takes effect on the next request, for staff as well as workers.
  return {
    userId,
    role: profile.role,
    displayName: personName(profile),
    active: profile.workers?.active ?? false,
    scope: scopeFor(profile.role, profile.zone_sides),
  };
});

const deny = (status: 401 | 403, error: string): Gate => ({
  ok: false,
  response: NextResponse.json({ error }, { status }),
});

/** Allow the given roles. Deactivated workers are always refused. */
export async function requireRole(...roles: UserRole[]): Promise<Gate> {
  const session = await getSession();
  if (!session) return deny(401, "unauthorized");
  if (!roles.includes(session.role)) return deny(403, "forbidden");
  if (!session.active) return deny(403, "account_inactive");
  return { ok: true, userId: session.userId, role: session.role, admin: createAdminClient(), scope: session.scope };
}

/** The supervisor screens. A supervisor's data is limited to `gate.scope` (lib/auth/scope.ts). */
export const requireStaff = () => requireRole("manager", "admin", "owner");
/** Managing staff accounts (the Staff page): owners and admins. */
export const requireAccountAdmin = () => requireRole("admin", "owner");
export const requireOwner = () => requireRole("owner");
export const requireWorker = () => requireRole("worker");
/**
 * Field work — scanning, logging tasks, "my logs", today's list. Open to supervisors (the
 * `manager` role), admins and owners as well as workers: a supervisor is a worker who also gets
 * the supervisor screens. Every log needs a `workers` row (task_logs.worker_id FK), which
 * migration 027 gives every staff account.
 */
export const requireFieldWork = () => requireRole("worker", "manager", "admin", "owner");
