import { describe, expect, it } from "vitest";
import { groupByTree } from "@/lib/derived/todayGroups";
import type { CaseTodo } from "@/types/database";

type Row = CaseTodo & { problem: { severity: number | null } };
const row = (tree: string, key: string, overdue: boolean, severity: number | null): Row =>
  ({ tree_id: tree, todo_key: key, overdue, problem: { severity } } as unknown as Row);

describe("groupByTree", () => {
  // Server order: overdue first, then by due date — a tree's to-dos end up far apart.
  const list = [row("A1", "a", true, 2), row("B2", "b", true, 1), row("C3", "c", false, 3), row("A1", "d", false, 4)];

  it("makes one group per tree, in the order of each tree's first to-do", () => {
    const g = groupByTree(list, null);
    expect(g.map((x) => x.treeId)).toEqual(["A1", "B2", "C3"]);
    expect(g[0].todos.map((t) => t.todo_key)).toEqual(["a", "d"]);
    expect(g[0].overdue).toBe(true);
    expect(g[0].severity).toBe(4);
    expect(g[2].overdue).toBe(false);
  });

  it("puts the tree being worked on first", () => {
    expect(groupByTree(list, "C3").map((x) => x.treeId)).toEqual(["C3", "A1", "B2"]);
  });

  it("ignores a pinned tree with nothing left", () => {
    expect(groupByTree(list, "Z9").map((x) => x.treeId)).toEqual(["A1", "B2", "C3"]);
  });
});
