import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validate } from "@/lib/validation";
import { checkFields, firstMissingRequiredField } from "@/lib/validation/fields";
import { normalizeFormData } from "@/lib/validation/normalize";
import type { DbTaskDefinition, DbTree, TaskField } from "@/types/database";

const tree = { tree_id: "AL1-1", qr_code: "QR_AL1-1_v1", lat: "18.7", long: "98.9", location_set_at: "2026-01-01T00:00:00Z" } as unknown as DbTree;
const amount: TaskField = { field_id: "amount", type: "numeric_counter", label_icon: "", label: { th: "", my: "", en: "" }, required: true, min: 0, max: 50, warn_above: 20, step: 1 };
const grades: TaskField = { field_id: "grade_counts", type: "grade_counter", label_icon: "", label: { th: "", my: "", en: "" }, required: true, required_unless: "final_pick", min: 0, max: 200, options: [{ value: "A", icon: "", label: { th: "A", my: "A", en: "A" } }] };
const finalPick: TaskField = { field_id: "final_pick", type: "toggle", label_icon: "", label: { th: "", my: "", en: "" }, required: false };
const def = (fields: TaskField[]) => ({ fields, min_completion_seconds: 12, min_qr_to_submit_seconds: 20 }) as unknown as DbTaskDefinition;

const base = (over: Partial<Parameters<typeof validate>[0]> = {}) => ({
  tree, taskDef: def([amount]), qrValue: "QR_AL1-1_v1",
  qrScannedAt: new Date("2026-01-01T00:00:00Z"), formOpenedAt: new Date("2026-01-01T00:00:10Z"),
  submittedAt: new Date("2026-01-01T00:01:00Z"), gpsLat: 18.7, gpsLong: 98.9, formData: { amount: 5 }, ...over,
});

// The test tree stands at 18.7, 98.9; put the farm fence (1 km) around it.
beforeEach(() => {
  vi.stubEnv("FARM_LAT", "18.7");
  vi.stubEnv("FARM_LONG", "98.9");
  vi.stubEnv("FARM_RADIUS_M", "1000");
});
afterEach(() => vi.unstubAllEnvs());

describe("validate — presence and timing (skipped in e2e by SKIP_VALIDATION)", () => {
  it("passes a clean submission at the tree", () => {
    expect(validate(base())).toMatchObject({ status: "passed", flags: [] });
  });
  it("flags a typed tree ID as manual entry (case-insensitive), not a QR mismatch", () => {
    expect(validate(base({ qrValue: "al1-1" })).flags).toEqual(["manual_entry"]);
    expect(validate(base({ qrValue: "QR_AL2-2_v1" })).flags).toContain("qr_mismatch");
  });
  it("doesn't flag a form opened without a scan (from a to-do on /today)", () => {
    expect(validate(base({ qrValue: null }))).toMatchObject({ status: "passed", flags: [] });
    expect(validate(base({ qrValue: null, gpsLat: null, gpsLong: null })).flags).toEqual(["gps_missing"]);
  });
  it("flags missing GPS, and a fix outside the farm fence", () => {
    expect(validate(base({ gpsLat: null, gpsLong: null })).flags).toContain("gps_missing");
    // ~2.2 km north: outside the 1 km fence.
    expect(validate(base({ gpsLat: 18.72, gpsLong: 98.9 })).flags).toEqual(["gps_off_farm"]);
    // Bangkok: far outside.
    expect(validate(base({ gpsLat: 13.7, gpsLong: 100.5 })).flags).toEqual(["gps_off_farm"]);
  });
  it("never judges the distance to the individual tree — only records it", () => {
    // ~110 m from the tree (a wrong or stale tree location, or a coarse phone): still at the farm.
    const r = validate(base({ gpsLat: 18.701, gpsLong: 98.9 }));
    expect(r.flags).toEqual([]);
    expect(Math.round(r.gpsDistanceMeters!)).toBe(111);
    // No captured tree location → nothing to record, still checked against the farm.
    const unlocated = { ...tree, location_set_at: null };
    expect(validate(base({ tree: unlocated, gpsLat: 18.701, gpsLong: 98.9 }))).toMatchObject({ flags: [], gpsDistanceMeters: null });
    expect(validate(base({ tree: unlocated, gpsLat: 13.7, gpsLong: 100.5 })).flags).toEqual(["gps_off_farm"]);
  });
  it("allows for GPS accuracy at the fence edge", () => {
    // ~1.1 km out: a precise fix is outside; a ±200 m fix could really be inside.
    expect(validate(base({ gpsLat: 18.71, gpsLong: 98.9, gpsAccuracy: 5 })).flags).toEqual(["gps_off_farm"]);
    expect(validate(base({ gpsLat: 18.71, gpsLong: 98.9, gpsAccuracy: 200 })).flags).toEqual([]);
    // Accuracy never excuses a wrong QR.
    expect(validate(base({ gpsAccuracy: 50, qrValue: "QR_AL2-2_v1" })).flags).toEqual(["qr_mismatch"]);
  });
  it("flags too-fast completion and QR-to-submit", () => {
    const fast = validate(base({ submittedAt: new Date("2026-01-01T00:00:15Z") }));
    expect(fast.flags).toEqual(expect.arrayContaining(["completion_too_fast", "qr_to_submit_too_fast"]));
  });
  it("SKIP_VALIDATION skips presence/timing but still enforces bounds", () => {
    vi.stubEnv("SKIP_VALIDATION", "true");
    expect(validate(base({ gpsLat: null, gpsLong: null, qrValue: "x" })).flags).toEqual([]);
    expect(validate(base({ formData: { amount: 51 } }))).toMatchObject({ status: "rejected", rejection: { code: "field_above_max", field: "amount", limit: 50 } });
  });
});

describe("fields and bounds", () => {
  it("rejects non-numbers and decimals where whole numbers are expected", () => {
    expect(validate(base({ formData: { amount: "abc" } })).rejection?.code).toBe("field_not_a_number");
    expect(validate(base({ formData: { amount: 3.5 } })).rejection?.code).toBe("field_not_whole_number");
  });
  it("soft-flags values outside the warning range", () => {
    expect(validate(base({ formData: { amount: 30 } }))).toMatchObject({ status: "flagged", flags: ["value_out_of_warn_range:amount"] });
  });
  it("an all-zero grade tally counts as missing — unless it's a last pick", () => {
    expect(firstMissingRequiredField({ grade_counts: { A: 0 } }, [grades, finalPick])?.field_id).toBe("grade_counts");
    expect(firstMissingRequiredField({ grade_counts: {}, final_pick: true }, [grades, finalPick])).toBeNull();
    expect(checkFields({ final_pick: true }, [grades, finalPick])).toEqual({ ok: true });
  });
  it("\"Who did it\" takes a non-empty list of distinct worker ids (042)", () => {
    const doers: TaskField = { field_id: "doers", type: "worker_multi_picker", label_icon: "👥", label: { th: "", my: "", en: "" }, required: true };
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    expect(checkFields({ doers: [a, b] }, [doers])).toEqual({ ok: true });
    expect(firstMissingRequiredField({ doers: [] }, [doers])?.field_id).toBe("doers");
    for (const bad of [[], [a, a], ["not-a-uuid"], a, [1]]) {
      expect(checkFields({ doers: bad }, [doers])).toMatchObject({ ok: false });
    }
  });
});

describe("normalizeFormData", () => {
  it("turns numeric strings into numbers so SQL integer checks agree", () => {
    expect(normalizeFormData({ amount: " 5 ", grade_counts: { A: "5.0" } }, [amount, grades]))
      .toEqual({ amount: 5, grade_counts: { A: 5 } });
  });
  it("leaves non-numeric values for validation to reject", () => {
    expect(normalizeFormData({ amount: "abc" }, [amount])).toEqual({ amount: "abc" });
  });
});
