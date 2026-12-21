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
