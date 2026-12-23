import type { TaskField } from "@/types/database";
import type { Rejection } from "./rejection";

export type FieldsResult = { ok: true } | { ok: false; rejection: Rejection };

/**
 * A value counts as "not filled in" if it's absent, blank, or a grade tally with no
 * fruit at all (`{}` or all zeros).
 *
 * Shared by the task form (to enable submit and point at the field) and the server, so
 * the browser and the API can't disagree about what "required" means.
 */
export function isMissing(field: TaskField, raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === "") return true;
  if (Array.isArray(raw)) return raw.length === 0;
  if (field.type === "text" && typeof raw === "string") return raw.trim() === "";
  if (field.type === "grade_counter") {
    if (typeof raw !== "object") return true;
    return !Object.values(raw as Record<string, unknown>).some((v) => Number(v) > 0);
  }
  return false;
}

/**
 * Single-choice fields whose value must be one of `options[].value`. The pickers' options
 * come from the DB (problem_types / products), filled in by lib/server/taskDefs.ts before
 * validation — so an inactive or made-up problem/product is refused here.
 */
const OPTION_FIELD_TYPES = ["dropdown", "color_picker", "severity_picker"];

/** The most people one record can name (worker_multi_picker). */
export const DOERS_MAX = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** product_picker's "no product" choice — it can't be ticked together with a product. */
export const PRODUCT_NONE = "none";

/** Longest free-text value accepted. */
export const TEXT_MAX_LENGTH = 1000;

/** Whether `field` must be filled in, given the rest of the form (see `required_unless`). */
export function isRequired(field: TaskField, formData: Record<string, unknown>): boolean {
  if (!field.required) return false;
  return !(field.required_unless && formData[field.required_unless] === true);
}

/** The first required field the worker hasn't filled in, or null if the form is complete. */
export function firstMissingRequiredField(
  formData: Record<string, unknown>,
  fields: TaskField[],
): TaskField | null {
  for (const field of fields) {
    if (isRequired(field, formData) && isMissing(field, formData[field.field_id])) return field;
  }
  return null;
}

/**
 * Layer 3 — submitted values match the task definition: required fields present, option
 * values from the declared list, grade keys known, toggles boolean. The API is reachable
 * directly, so the browser's checks aren't enough on their own.
 *
 * set_picker values are only shape-checked here; whether the set exists, belongs to this
 * tree and is open is enforced in the submit_task_log RPC (domain integrity).
 */
export function checkFields(formData: Record<string, unknown>, fields: TaskField[]): FieldsResult {
  for (const field of fields) {
    const raw = formData[field.field_id];
    const fail = (code: Rejection["code"], option?: string): FieldsResult =>
      ({ ok: false, rejection: { code, field: field.field_id, option } });

    if (isMissing(field, raw)) {
      if (isRequired(field, formData)) return fail("field_required");
      continue;
    }

    if (OPTION_FIELD_TYPES.includes(field.type)) {
      const allowed = (field.options ?? []).map((o) => o.value);
      if (allowed.length > 0 && !allowed.includes(String(raw))) return fail("field_invalid_option");
    }

    if (field.type === "grade_counter") {
      const allowed = (field.options ?? []).map((o) => o.value);
      for (const key of Object.keys(raw as Record<string, unknown>)) {
        if (allowed.length > 0 && !allowed.includes(key)) return fail("field_invalid_option", key);
      }
    }

    if (field.type === "toggle" && typeof raw !== "boolean") return fail("field_invalid_option");
    if (field.type === "set_picker" && typeof raw !== "string") return fail("field_invalid_option");

    // Several products can be mixed into one treatment. A single string is an older
    // log's value (corrections re-validate it), so it's still accepted.
    if (field.type === "product_picker") {
      const picks = typeof raw === "string" ? [raw] : raw;
      if (!Array.isArray(picks)) return fail("field_invalid_option");
      const allowed = (field.options ?? []).map((o) => o.value);
      const bad = picks.find((v) => typeof v !== "string" || (allowed.length > 0 && !allowed.includes(v)));
      if (bad !== undefined) return fail("field_invalid_option", String(bad));
      if (new Set(picks).size !== picks.length) return fail("field_invalid_option");
      if (picks.length > 1 && picks.includes(PRODUCT_NONE)) return fail("field_invalid_option", PRODUCT_NONE);
    }

    // A report can name several problems (each becomes its own case, 029). A single string
    // is an older draft's or log's value, so it's still accepted.
    if (field.type === "problem_picker") {
      const picks = typeof raw === "string" ? [raw] : raw;
      if (!Array.isArray(picks)) return fail("field_invalid_option");
      const allowed = (field.options ?? []).map((o) => o.value);
      const bad = picks.find((v) => typeof v !== "string" || (allowed.length > 0 && !allowed.includes(v)));
      if (bad !== undefined) return fail("field_invalid_option", String(bad));
      if (new Set(picks).size !== picks.length) return fail("field_invalid_option");
    }

    // Everyone who did the work (042): worker ids, at least one. Whether each is an active
    // worker is checked by the RPC (invalid_doer) — the option list here includes old staff.
    if (field.type === "worker_multi_picker") {
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > DOERS_MAX) return fail("field_invalid_option");
      if (raw.some((v) => typeof v !== "string" || !UUID_RE.test(v))) return fail("field_invalid_option");
      if (new Set(raw).size !== raw.length) return fail("field_invalid_option");
    }

    if (field.type === "multi_choice") {
      if (!Array.isArray(raw)) return fail("field_invalid_option");
      const allowed = (field.options ?? []).map((o) => o.value);
      const bad = raw.find((v) => typeof v !== "string" || !allowed.includes(v));
      if (bad !== undefined) return fail("field_invalid_option", String(bad));
      if (new Set(raw).size !== raw.length) return fail("field_invalid_option");
    }
    // Whose folder a photo must come from is checked by the API (it knows the worker).
    // A multi-photo field (max_photos > 1) holds a list; a single-photo field one string.
    if (field.type === "photo") {
      const max = field.max_photos ?? 1;
      if (typeof raw !== "string") {
        if (max <= 1 || !Array.isArray(raw)) return fail("field_invalid_option");
        if (raw.length > max || raw.some((v) => typeof v !== "string" || v === "")) return fail("field_invalid_option");
        if (new Set(raw).size !== raw.length) return fail("field_invalid_option");
      }
    }
    if (field.type === "text") {
      if (typeof raw !== "string") return fail("field_invalid_option");
      if (raw.length > TEXT_MAX_LENGTH) return fail("field_too_long");
    }
  }

  return { ok: true };
}
