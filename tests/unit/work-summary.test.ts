import { describe, expect, it } from "vitest";
import { summarizeWork } from "../../lib/derived/workSummary";
import type { WorkReport } from "../../lib/client/queries";

const base: WorkReport = {
  today: "2026-12-10", date: "2026-12-10", span: "day", from: "2026-12-10", to: "2026-12-10",
  zones: [{ zone: "A", side: "L", trees: 10 }, { zone: "A", side: "R", trees: 8 }, { zone: "D", side: "", trees: 5 }],
  watering: [], sprays: [], logs: [], caseTodos: [], careTodos: [], products: {},
};
const water = (zone: string, side: string, day: string, worker_name = "Aye") =>
  ({ routine_log_id: `${zone}${side}${day}`, zone, side, day, worker_id: "w", worker_name, duration_minutes: null, note: null, created_at: `${day}T08:00:00+07:00` });
const log = (tree_id: string, zone: string, side: string, worker_name: string | null = "Aye") =>
  ({ log_id: `${tree_id}-${Math.random()}`, tree_id, zone, side, task_def_id: "t", task_type: "soil", worker_id: "w", worker_name,
     submitted_at: "2026-12-10T09:00:00+07:00", validation_status: "passed", qr_value: "" }) as WorkReport["logs"][number];
const spray = (zone: string, side: string, voided = false) =>
  ({ spray_id: `${zone}${side}${voided}`, zone, side, row_from: 1, row_to: 5, whole_zone: true, spray_kind: null, problem_type_id: null,
     products: [], amount: null, unit: null, photo_urls: [], note: null, worker_id: "w", sprayed_at: "2026-12-10T07:00:00+07:00",
     voided_at: voided ? "2026-12-10T08:00:00+07:00" : null, worker_name: "Ko", day: "2026-12-10" }) as WorkReport["sprays"][number];
const caseTodo = (zone: string, side: string, overdue: boolean) =>
  ({ todo_key: `${zone}${side}${overdue}`, case_id: "c", tree_id: "AL1-1", zone, side, kind: "treat", due_date: "2026-12-10", overdue,
     problem: { name_th: "", name_my: "", name_en: "", icon: "" } }) as WorkReport["caseTodos"][number];

describe("summarizeWork", () => {
  it("sums done and outstanding across the farm, and names the zones not watered", () => {
    const s = summarizeWork({
      ...base,
      watering: [water("A", "L", "2026-12-10")],
      logs: [log("AL1-1", "A", "L"), log("AL1-1", "A", "L"), log("AR1-1", "A", "R", "Ko")],
      sprays: [spray("D", ""), spray("A", "R", true)],
      caseTodos: [caseTodo("A", "L", true), caseTodo("A", "R", false)],
    });
    expect([s.wateredSlots, s.wateringSlots]).toEqual([1, 3]);
    expect(s.notWateredZones).toEqual(["AR", "D"]);
    expect([s.records, s.recordTrees, s.sprays]).toEqual([3, 2, 1]); // a voided spray isn't work done
    expect(s.done).toBe(5);
    expect([s.pending, s.overdue, s.problemTodos]).toEqual([2, 1, 2]);
    expect(s.byWorker).toEqual([
      { name: "Aye", records: 2, watering: 1, sprays: 0, total: 3 },
      { name: "Ko", records: 1, watering: 0, sprays: 1, total: 2 },
    ]);
  });

  it("narrows to one zone side", () => {
    const s = summarizeWork({ ...base, logs: [log("AL1-1", "A", "L"), log("D1-1", "D", "")], caseTodos: [caseTodo("D", "", true)] }, "D");
    expect([s.records, s.pending, s.wateringSlots, s.notWateredZones]).toEqual([1, 1, 1, ["D"]]);
  });

  it("in a week, counts only the days up to today", () => {
    const s = summarizeWork({
      ...base, span: "week", from: "2026-12-07", to: "2026-12-13",
      watering: [water("A", "L", "2026-12-07"), water("A", "L", "2026-12-08")],
    }, "AL");
    expect([s.wateredSlots, s.wateringSlots]).toEqual([2, 4]); // Mon–Thu
  });
});
