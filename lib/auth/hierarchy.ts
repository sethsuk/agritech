import type { UserRole } from "@/types/database";

/**
 * The staff hierarchy (owner, Dec 2026): owner → admin → supervisor (role `manager`) →
 * worker. Pure rules, so the API routes and the screens agree and unit tests can pin them.
 *
 *   owner       edits admins, supervisors and workers; whole farm
 *   admin       edits supervisors and workers; whole farm
 *   supervisor  edits and assigns only their own team (workers.supervisor_id = them);
 *               sees only their zones (lib/auth/scope.ts)
 *   worker      —
 * Nobody edits an owner in the app.
 */

export interface Actor { userId: string; role: UserRole }

/** Owners and admins: whole-farm view, manage supervisors and workers. */
export function isAccountAdmin(role: UserRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}
export interface Target { id: string; role: UserRole; supervisorId: string | null }

/** Roles an actor may create, in the order a form offers them. */
export function creatableRoles(role: UserRole): UserRole[] {
  if (role === "owner") return ["admin", "manager", "worker"];
  if (role === "admin") return ["manager", "worker"];
  if (role === "manager") return ["worker"];
  return [];
}

/** Whether `actor` may edit `target`'s account (name, language, PIN, active, team, zones…). */
export function canEditAccount(actor: Actor, target: Target): boolean {
  if (target.role === "owner") return false;
  if (actor.role === "owner") return true;
  if (actor.role === "admin") return target.role === "manager" || target.role === "worker";
  if (actor.role === "manager") return target.role === "worker" && target.supervisorId === actor.userId;
  return false;
}

/** Whether `actor` may change someone's role (admin ⇄ supervisor): owners only. */
export const canChangeRole = (actor: Actor) => actor.role === "owner";

/**
 * Whether `actor` may assign work (a problem case) to `worker`. A supervisor: their own
 * team, or themselves. Admins and owners: anyone. Workers can still TAKE any problem
 * themselves (claim) — this only limits who a supervisor hands work to.
 */
export function canAssignTo(actor: Actor, worker: { workerId: string; supervisorId: string | null }): boolean {
  if (actor.role === "owner" || actor.role === "admin") return true;
  if (actor.role === "manager") return worker.workerId === actor.userId || worker.supervisorId === actor.userId;
  return false;
}
