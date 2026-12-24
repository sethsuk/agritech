import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskField } from "@/types/database";

/**
 * Plan steps that use no product (040; owner, 21 Dec 2026): hands-on treat steps and the
 * post-harvest plan's check/assess steps — and growth stages done by hand (041). Their form has no product picker, so the product
 * field is neither shown (start-log tells the form) nor required (submit-log, corrections).
 * One rule for all three, keyed by the step the log belongs to.
 */
export async function stepHidesProduct(
  admin: SupabaseClient,
  step: { stepId: string | null | undefined; planStep: boolean } | { stageId: string | null | undefined },
): Promise<boolean> {
  if ("stageId" in step) {
    if (!step.stageId) return false;
    const { data } = await admin.from("growth_stages").select("no_product").eq("stage_id", step.stageId)
      .maybeSingle<{ no_product: boolean }>();
    return data?.no_product === true;
  }
  if (!step.stepId) return false;
  const { data } = await admin.from(step.planStep ? "care_plan_steps" : "problem_steps")
    .select("no_product").eq("step_id", step.stepId).maybeSingle<{ no_product: boolean }>();
  return data?.no_product === true;
}

/** The form's fields without its product picker. */
export function withoutProduct(fields: TaskField[]): TaskField[] {
  return fields.filter((f) => f.type !== "product_picker");
}

/** `stepHidesProduct` for an existing log, from whichever step it belongs to. */
export function logHidesProduct(
  admin: SupabaseClient,
  row: { step_id?: string | null; plan_step_id?: string | null; stage_id?: string | null } | null | undefined,
): Promise<boolean> {
  if (row?.stage_id) return stepHidesProduct(admin, { stageId: row.stage_id });
  return row?.plan_step_id
    ? stepHidesProduct(admin, { stepId: row.plan_step_id, planStep: true })
    : stepHidesProduct(admin, { stepId: row?.step_id, planStep: false });
}

/**
 * case_todos rows carry a step's suggested products but not whether it is a hands-on step
 * (`problem_steps.no_product`). Mark those, so a screen says "no medicine for this step"
 * instead of showing nothing — the farm read the empty spot as "the app doesn't say which
 * medicine" (Dec 2026: base rot opens the base on day 0 and treats the wound on day 7).
 */
export async function withNoProduct<T extends { step_id: string | null }>(
  admin: SupabaseClient, todos: T[],
): Promise<(T & { no_product: boolean })[]> {
  if (todos.length === 0) return [];
  return markNoProduct(todos, await handsOnSteps(admin));
}

/** The problem steps that use no product — load it alongside other queries, then markNoProduct. */
export async function handsOnSteps(admin: SupabaseClient): Promise<Set<string>> {
  const { data } = await admin.from("problem_steps").select("step_id").eq("no_product", true)
    .returns<{ step_id: string }[]>();
  return new Set((data ?? []).map((s) => s.step_id));
}

export function markNoProduct<T extends { step_id: string | null }>(todos: T[], handsOn: Set<string>): (T & { no_product: boolean })[] {
  return todos.map((t) => ({ ...t, no_product: t.step_id !== null && handsOn.has(t.step_id) }));
}
