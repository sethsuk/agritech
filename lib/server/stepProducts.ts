import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskField } from "@/types/database";

/**
 * Plan steps that use no product (040; owner, 21 Dec 2026): hands-on treat steps and the
 * post-harvest plan's check/assess steps. Their form has no product picker, so the product
 * field is neither shown (start-log tells the form) nor required (submit-log, corrections).
 * One rule for all three, keyed by the step the log belongs to.
 */
export async function stepHidesProduct(
  admin: SupabaseClient,
  step: { stepId: string | null | undefined; planStep: boolean },
): Promise<boolean> {
  if (!step.stepId) return false;
  const { data } = await admin.from(step.planStep ? "care_plan_steps" : "problem_steps")
    .select("no_product").eq("step_id", step.stepId).maybeSingle<{ no_product: boolean }>();
  return data?.no_product === true;
}

/** The form's fields without its product picker. */
export function withoutProduct(fields: TaskField[]): TaskField[] {
  return fields.filter((f) => f.type !== "product_picker");
}
