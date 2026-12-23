import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { checkFields, isMissing, firstMissingRequiredField } from "@/lib/validation/fields";
import { hydrateFields, type Catalog } from "@/lib/server/taskDefs";
import { isOwnPhotoUrl, photoFieldsAreOwn } from "@/lib/server/photos";
import { actionableTodos, nextUpcomingTodo } from "@/lib/derived/todos";
import { dict } from "@/lib/i18n/dictionary";
import { formValueLabel } from "@/lib/i18n/labels";
import { photoUrls } from "@/lib/photoValue";
import type { CaseTodo, TaskField } from "@/types/database";

const L = { th: "x", my: "x", en: "x" };
const catalog: Catalog = {
  problemTypes: [
    { problem_type_id: "root_rot", problem_group: "disease", name_th: "รากเน่า", name_my: "รากเน่า", name_en: "Root rot", icon: "🫚" },
    { problem_type_id: "unknown", problem_group: "other", name_th: "ไม่แน่ใจ", name_my: "ไม่แน่ใจ", name_en: "Not sure", icon: "❓" },
  ],
  people: [],
  products: [
    { product_id: "R46", name_th: "#46", name_my: "#46", name_en: "#46", package_th: null, package_my: null, package_en: null, spray_kinds: ["root_rot"] },
    { product_id: "R42", name_th: "#42", name_my: "#42", name_en: "#42", package_th: "กล่องม่วง", package_my: "ခရမ်းရောင်ဘူး", package_en: "purple box", spray_kinds: ["fungicide"] },
  ],
};
const fields: TaskField[] = hydrateFields([
  { field_id: "problem_type", type: "problem_picker", label_icon: "", label: L, required: true },
  { field_id: "product", type: "product_picker", label_icon: "", label: L, required: false },
  { field_id: "location", type: "multi_choice", label_icon: "", label: L, required: true,
    options: [{ value: "leaf", icon: "", label: L }, { value: "root", icon: "", label: L }] },
  { field_id: "photo_spot", type: "photo", label_icon: "", label: L, required: true },
  { field_id: "note", type: "text", label_icon: "", label: L, required: false },
], catalog);
const valid = { problem_type: "root_rot", location: ["root"], photo_spot: "https://x/p.jpg" };

describe("problem form fields", () => {
  it("fills picker options from the catalog, grouped, plus none/other products", () => {
    expect(fields[0].options?.map((o) => [o.value, o.group])).toEqual([["root_rot", "disease"], ["unknown", "other"]]);
    expect(fields[1].options?.map((o) => o.value)).toEqual(["R46", "R42", "none", "other"]);
  });

  it("product options carry the shelf hint and spray kinds (farm: match the bottle on the shelf)", () => {
    const [r46, r42] = fields[1].options!;
    expect(r46.hint).toBeUndefined();
    expect(r46.kinds).toEqual(["root_rot"]);
    expect(r42.hint).toEqual({ th: "กล่องม่วง", my: "ခရမ်းရောင်ဘူး", en: "purple box" });
    expect(r42.kinds).toEqual(["fungicide"]);
  });

  it("accepts a complete report", () => {
    expect(checkFields(valid, fields)).toEqual({ ok: true });
    expect(checkFields({ ...valid, product: "none", note: "ok" }, fields)).toEqual({ ok: true });
  });

  it("refuses a problem or product that isn't in the DB lists", () => {
    expect(checkFields({ ...valid, problem_type: "made_up" }, fields)).toMatchObject({ ok: false, rejection: { code: "field_invalid_option", field: "problem_type" } });
    expect(checkFields({ ...valid, product: "R99" }, fields)).toMatchObject({ ok: false, rejection: { field: "product" } });
  });

  it("product_picker: several products together; none can't be mixed with a product", () => {
    expect(checkFields({ ...valid, product: ["R46", "other"] }, fields)).toEqual({ ok: true });
    expect(checkFields({ ...valid, product: ["none"] }, fields)).toEqual({ ok: true });
    expect(checkFields({ ...valid, product: "R46" }, fields)).toEqual({ ok: true }); // older logs
    expect(checkFields({ ...valid, product: ["R46", "R99"] }, fields)).toMatchObject({ ok: false, rejection: { field: "product", option: "R99" } });
    expect(checkFields({ ...valid, product: ["R46", "R46"] }, fields)).toMatchObject({ ok: false });
    expect(checkFields({ ...valid, product: ["R46", "none"] }, fields)).toMatchObject({ ok: false, rejection: { option: "none" } });
    expect(isMissing(fields[1], [])).toBe(true);
    expect(formValueLabel(fields[1], ["R46", "other"], "en")).toBe("🧴 #46, 📝 Other (write it in the note)");
    expect(formValueLabel(fields[1], "R46", "en")).toBe("🧴 #46");
  });

  it("problem_picker: several problems in one report; unknown or repeated ones refused", () => {
    expect(checkFields({ ...valid, problem_type: ["root_rot", "unknown"] }, fields)).toEqual({ ok: true });
    expect(checkFields({ ...valid, problem_type: "root_rot" }, fields)).toEqual({ ok: true }); // older drafts
    expect(checkFields({ ...valid, problem_type: ["root_rot", "made_up"] }, fields)).toMatchObject({ ok: false, rejection: { field: "problem_type", option: "made_up" } });
    expect(checkFields({ ...valid, problem_type: ["root_rot", "root_rot"] }, fields)).toMatchObject({ ok: false });
    expect(firstMissingRequiredField({ ...valid, problem_type: [] }, fields)?.field_id).toBe("problem_type");
  });

  it("photo: a multi-photo field takes 1..max_photos URLs; a single-photo field one string", () => {
    const multi: TaskField[] = [{ field_id: "photo_spot", type: "photo", label_icon: "", label: L, required: true, max_photos: 4 }];
    expect(checkFields({ photo_spot: ["a", "b", "c", "d"] }, multi)).toEqual({ ok: true });
    expect(checkFields({ photo_spot: "a" }, multi)).toEqual({ ok: true }); // older logs
    expect(checkFields({ photo_spot: ["a", "b", "c", "d", "e"] }, multi)).toMatchObject({ ok: false, rejection: { field: "photo_spot" } });
    expect(checkFields({ photo_spot: ["a", "a"] }, multi)).toMatchObject({ ok: false });
    expect(checkFields({ photo_spot: [] }, multi)).toMatchObject({ ok: false, rejection: { code: "field_required" } });
    expect(checkFields({ ...valid, photo_spot: ["a", "b"] }, fields)).toMatchObject({ ok: false }); // max 1
    expect(photoUrls(["a", "", 3, "b"])).toEqual(["a", "b"]);
    expect(photoUrls("a")).toEqual(["a"]);
    expect(photoUrls(undefined)).toEqual([]);
  });

  it("multi_choice: an empty list is missing; unknown or repeated values are refused", () => {
    expect(isMissing(fields[2], [])).toBe(true);
    expect(firstMissingRequiredField({ ...valid, location: [] }, fields)?.field_id).toBe("location");
    expect(checkFields({ ...valid, location: ["trunk"] }, fields)).toMatchObject({ ok: false, rejection: { field: "location", option: "trunk" } });
    expect(checkFields({ ...valid, location: ["root", "root"] }, fields)).toMatchObject({ ok: false });
    expect(checkFields({ ...valid, location: "root" }, fields)).toMatchObject({ ok: false });
  });

  it("a required photo must be present; text has a length cap", () => {
    expect(firstMissingRequiredField({ ...valid, photo_spot: undefined }, fields)?.field_id).toBe("photo_spot");
    expect(checkFields({ ...valid, note: "x".repeat(1001) }, fields)).toMatchObject({ ok: false, rejection: { code: "field_too_long" } });
    expect(isMissing(fields[4], "   ")).toBe(true);
  });

  it("labels multi-choice values and photos for display", () => {
    expect(formValueLabel(fields[2], ["leaf", "root"], "en")).toBe(" x,  x");
    expect(formValueLabel(fields[3], "https://x/p.jpg", "en")).toBe("📷");
  });
});

describe("photo ownership", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co"));
  afterEach(() => vi.unstubAllEnvs());
  const own = "https://proj.supabase.co/storage/v1/object/public/task-photos/w1/1733400000000.jpg";

  it("accepts only the worker's own uploads", () => {
    expect(isOwnPhotoUrl(own, "w1")).toBe(true);
    expect(isOwnPhotoUrl(own, "w2")).toBe(false);
    expect(isOwnPhotoUrl("https://evil.example/w1/1.jpg", "w1")).toBe(false);
  });

  it("checks every photo field of a form", () => {
    expect(photoFieldsAreOwn({ photo_spot: own }, fields, "w1")).toBe(true);
    expect(photoFieldsAreOwn({ photo_spot: own }, fields, "w2")).toBe(false);
    expect(photoFieldsAreOwn({}, fields, "w1")).toBe(true);
    const other = own.replace("/w1/", "/w2/");
    expect(photoFieldsAreOwn({ photo_spot: [own, own.replace("1733400000000", "1733400000001")] }, fields, "w1")).toBe(true);
    expect(photoFieldsAreOwn({ photo_spot: [own, other] }, fields, "w1")).toBe(false);
    expect(photoFieldsAreOwn({ photo_spot: [own, 7] }, fields, "w1")).toBe(false);
    expect(photoFieldsAreOwn({ photo_spot: { url: own } }, fields, "w1")).toBe(false);
  });
});

describe("problem to-dos", () => {
  const todo = (o: Partial<CaseTodo>): CaseTodo => ({
    todo_key: `case:c1:${o.step_id ?? "severity"}`, case_id: "c1", tree_id: "ZQ1-1", zone: "Z", side: "L",
    problem_type_id: "root_rot", step_id: null, kind: "check", day_offset: null,
    action_th: "", action_my: "", action_en: "", suggested_products: [], confirmed: false,
    due_date: "2026-12-05", done_log_id: null, done: false, overdue: false, due_today: false, ...o,
  });

  it("lists every due treatment but only the latest due check, overdue first", () => {
    const out = actionableTodos([
      todo({ step_id: "w1", kind: "treat", due_date: "2026-12-01", overdue: true }),
      todo({ step_id: "c3", due_date: "2026-12-03", overdue: true }),
      todo({ step_id: "c7", due_date: "2026-12-05", due_today: true }),
      todo({ step_id: "w2", kind: "treat", due_date: "2026-12-08" }),        // not due yet
      todo({ step_id: "c0", due_date: "2026-11-30", overdue: true, done: true }), // done
    ]);
    expect(out.map((t) => t.step_id)).toEqual(["w1", "c7"]);
  });

  it("a plan check beats the severity follow-up due the same day", () => {
    const out = actionableTodos([
      todo({ step_id: null, due_date: "2026-12-05", due_today: true }),
      todo({ step_id: "c7", due_date: "2026-12-05", due_today: true }),
    ]);
    expect(out.map((t) => t.step_id)).toEqual(["c7"]);
  });

  it("finds the next upcoming step", () => {
    const rows = [todo({ step_id: "w2", kind: "treat", due_date: "2026-12-08" }), todo({ step_id: "c14", due_date: "2026-12-15" })];
    expect(nextUpcomingTodo(rows, "c1")?.step_id).toBe("w2");
    expect(nextUpcomingTodo(rows, "other")).toBeNull();
  });
});

describe("every error code has a message", () => {
  // Codes the SQL returns ({"error": "<code>"}) and the API routes return ({ error: "<code>" }).
  // A code without an err_ entry would show the generic "something went wrong".
  const read = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? read(join(dir, e.name)) : /\.(sql|ts)$/.test(e.name) ? [readFileSync(join(dir, e.name), "utf8")] : []);

  it("covers the migrations and API routes", () => {
    const src = [...read("supabase/migrations"), ...read("app/api"), ...read("lib/server")].join("\n");
    const codes = new Set([
      ...[...src.matchAll(/'error',\s*'([a-z_]+)'/g)].map((m) => m[1]),
      ...[...src.matchAll(/error:\s*"([a-z_]+)"/g)].map((m) => m[1]),
    ]);
    // Rejections carry their own rej_<code> messages.
    codes.delete("submission_rejected");
    expect(codes.size).toBeGreaterThan(30);
    const missing = [...codes].filter((c) => !(`err_${c}` in dict));
    expect(missing).toEqual([]);
  });
});
