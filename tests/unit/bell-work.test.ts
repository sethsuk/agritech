import { describe, expect, it } from "vitest";
import { bellWork } from "@/lib/derived/bellWork";
import type { WorkReport } from "@/lib/client/queries";

const TODAY = "2026-12-26";
const todo = (tree_id: string, due_date: string, kind: "treat" | "check" = "treat"): WorkReport["caseTodos"][number] => ({
  todo_key: `${tree_id}|${due_date}|${kind}`, case_id: "c", tree_id, zone: tree_id[0], side: "", kind,
  due_date, overdue: due_date < TODAY, problem: { name_th: "ก", name_my: "က", name_en: "Rot", icon: "🍂" },
});
const step = (tree_id: string, end_date: string): WorkReport["careTodos"][number] => ({
  todo_key: `${tree_id}|${end_date}|plan`, plan_id: "p", tree_id, zone: tree_id[0], side: "", step_id: "PH-01",
  title_th: "ก", title_my: "က", title_en: "Feed", end_date, overdue: end_date < TODAY, staff_only: false,
});
const report = (caseTodos: WorkReport["caseTodos"], careTodos: WorkReport["careTodos"] = []) => ({ today: TODAY, caseTodos, careTodos });

describe("bellWork", () => {
  it("lists a tree once with all its overdue work, the longest overdue tree first", () => {
    const { overdue } = bellWork(report([todo("D3-10", "2026-12-25"), todo("D3-8", "2026-12-25"), todo("D3-10", "2026-12-23", "check"), todo("D3-9", "2026-12-25")]));
    expect(overdue.map((t) => [t.tree_id, t.items.map((i) => i.due)])).toEqual([
      ["D3-10", ["2026-12-23", "2026-12-25"]], ["D3-8", ["2026-12-25"]], ["D3-9", ["2026-12-25"]],
    ]);
  });

  it("shows work on its last day, and nothing that still has days left", () => {
    const { overdue, today } = bellWork(report([todo("D3-8", "2026-12-29"), todo("D2-5", TODAY)], [step("D4-1", "2027-01-05")]));
    expect(overdue).toEqual([]);
    expect(today.map((t) => t.tree_id)).toEqual(["D2-5"]);
  });

  it("includes care-plan steps", () => {
    const b = bellWork(report([todo("D1-1", "2026-12-24")], [step("D1-1", "2026-12-20"), step("D1-2", TODAY)]));
    expect(b.overdue[0].items.map((i) => i.kind)).toEqual(["plan", "treat"]);
    expect(b.today.map((t) => t.tree_id)).toEqual(["D1-2"]);
  });

  it("keeps to one zone side when asked", () => {
    const r = report([todo("D3-8", "2026-12-25"), todo("B1-1", "2026-12-25")]);
    expect(bellWork(r, "B").overdue.map((t) => t.tree_id)).toEqual(["B1-1"]);
    expect(bellWork(r).overdue).toHaveLength(2);
  });
});
