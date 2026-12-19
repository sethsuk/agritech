import { describe, expect, it } from "vitest";
import { isUnassigned, unassignedCount, unassignedOverdue, workersBehind, type ProblemCountRow } from "@/lib/derived/problemOwners";

const row = (p: Partial<ProblemCountRow>): ProblemCountRow =>
  ({ zone: "A", side: "L", open: 0, ready: 0, overdue: 0, worker_id: null, worker_name: null, ...p });

describe("problem owners", () => {
  const rows = [
    row({ open: 3, ready: 1, overdue: 2 }),                                    // AL, nobody
    row({ side: "R", open: 2, overdue: 2 }),                                   // AR, nobody
    row({ open: 4, overdue: 1, worker_id: "w1", worker_name: "Myo" }),
    row({ side: "R", open: 2, overdue: 2, worker_id: "w1", worker_name: "Myo" }),
    row({ open: 5, overdue: 3, worker_id: "w2", worker_name: "Nam" }),
    row({ open: 1, overdue: 0, worker_id: "w3", worker_name: "Lek" }),          // not behind
  ];

  it("counts live unassigned problems (open + waiting to close) and their overdue ones", () => {
    expect(unassignedCount(rows)).toBe(6);
    expect(unassignedOverdue(rows)).toBe(4);
  });

  it("sums a worker's overdue problems across zones, most behind first, ties by name", () => {
    expect(workersBehind(rows)).toEqual([
      { workerId: "w1", name: "Myo", overdue: 3 },
      { workerId: "w2", name: "Nam", overdue: 3 },
    ]);
  });

  it("a closed problem is never 'unassigned'", () => {
    expect(isUnassigned({ status: "open", assignee: null })).toBe(true);
    expect(isUnassigned({ status: "ready_to_close", assignee: undefined })).toBe(true);
    expect(isUnassigned({ status: "closed", assignee: null })).toBe(false);
    expect(isUnassigned({ status: "open", assignee: { worker_id: "w1", users: null } })).toBe(false);
  });
});
