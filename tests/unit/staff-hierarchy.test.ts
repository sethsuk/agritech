import { describe, expect, it } from "vitest";
import { inScope, scopeOrFilter } from "@/lib/auth/scope";
import { canAssignTo, canChangeRole, canEditAccount, creatableRoles, isAccountAdmin } from "@/lib/auth/hierarchy";

const owner = { userId: "o", role: "owner" as const };
const admin = { userId: "a", role: "admin" as const };
const mongkol = { userId: "m1", role: "manager" as const };
const kyawmin = { userId: "m2", role: "manager" as const };
const worker = { userId: "w", role: "worker" as const };

describe("zone scope", () => {
  it("whole farm (null) sees everything, even rows with no zone", () => {
    expect(inScope({ zone: "D", side: "" }, null)).toBe(true);
    expect(inScope({ zone: null, side: null }, null)).toBe(true);
  });
  it("a supervisor sees only their zone sides", () => {
    const scope = ["AL", "AR"];
    expect(inScope({ zone: "A", side: "L" }, scope)).toBe(true);
    expect(inScope({ zone: "A", side: "N" }, scope)).toBe(false);
    expect(inScope({ zone: "D", side: "" }, ["D", "EL"])).toBe(true);
    expect(inScope({ zone: "E", side: "R" }, ["D", "EL"])).toBe(false);
  });
  it("a row with no zone (an alert without a tree) and an empty scope show nothing", () => {
    expect(inScope({ zone: null, side: null }, ["AL"])).toBe(false);
    expect(inScope({ zone: "A", side: "L" }, [])).toBe(false);
  });
  it("builds a PostgREST filter, with the empty side of zones B/C/D", () => {
    expect(scopeOrFilter(["AL", "D"])).toBe("and(zone.eq.A,side.eq.L),and(zone.eq.D,side.eq.)");
    expect(scopeOrFilter([])).toBeNull();
    expect(scopeOrFilter(["bogus"])).toBeNull();
  });
});

describe("who edits whom", () => {
  const t = (role: "owner" | "admin" | "manager" | "worker", supervisorId: string | null = null) => ({ id: "t", role, supervisorId });
  it("owners edit admins, supervisors and workers — never an owner", () => {
    expect(canEditAccount(owner, t("admin"))).toBe(true);
    expect(canEditAccount(owner, t("manager"))).toBe(true);
    expect(canEditAccount(owner, t("worker"))).toBe(true);
    expect(canEditAccount(owner, t("owner"))).toBe(false);
  });
  it("admins edit supervisors and workers, not admins", () => {
    expect(canEditAccount(admin, t("manager"))).toBe(true);
    expect(canEditAccount(admin, t("worker"))).toBe(true);
    expect(canEditAccount(admin, t("admin"))).toBe(false);
  });
  it("a supervisor edits only their own team's workers", () => {
    expect(canEditAccount(mongkol, t("worker", "m1"))).toBe(true);
    expect(canEditAccount(mongkol, t("worker", "m2"))).toBe(false);
    expect(canEditAccount(mongkol, t("worker", null))).toBe(false);
    expect(canEditAccount(mongkol, t("manager"))).toBe(false);
    expect(canEditAccount(worker, t("worker", "w"))).toBe(false);
  });
  it("only owners change roles or create admins", () => {
    expect(canChangeRole(owner)).toBe(true);
    expect(canChangeRole(admin)).toBe(false);
    expect(creatableRoles("owner")).toEqual(["admin", "manager", "worker"]);
    expect(creatableRoles("admin")).toEqual(["manager", "worker"]);
    expect(creatableRoles("manager")).toEqual(["worker"]);
    expect(creatableRoles("worker")).toEqual([]);
  });
  it("owners and admins manage staff", () => {
    expect(isAccountAdmin("owner")).toBe(true);
    expect(isAccountAdmin("admin")).toBe(true);
    expect(isAccountAdmin("manager")).toBe(false);
  });
});

describe("who a supervisor assigns", () => {
  it("their own team or themselves", () => {
    expect(canAssignTo(mongkol, { workerId: "w1", supervisorId: "m1" })).toBe(true);
    expect(canAssignTo(mongkol, { workerId: "m1", supervisorId: null })).toBe(true);
    expect(canAssignTo(mongkol, { workerId: "w2", supervisorId: "m2" })).toBe(false);
    expect(canAssignTo(kyawmin, { workerId: "w1", supervisorId: "m1" })).toBe(false);
  });
  it("admins and owners assign anyone", () => {
    expect(canAssignTo(admin, { workerId: "w2", supervisorId: "m2" })).toBe(true);
    expect(canAssignTo(owner, { workerId: "w3", supervisorId: null })).toBe(true);
  });
});
