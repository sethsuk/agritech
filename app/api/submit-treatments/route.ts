import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";
import { validate } from "@/lib/validation";
import { normalizeFormData } from "@/lib/validation/normalize";
import { hydrateTaskDef } from "@/lib/server/taskDefs";
import { handsOnSteps, withoutProduct } from "@/lib/server/stepProducts";
import { photoFieldsAreOwn } from "@/lib/server/photos";
import { checkSubmission, logRow, RPC_ERROR_STATUS, SubmissionSchema } from "@/lib/server/logSubmission";
import type { DbTree, DbTaskDefinition } from "@/types/database";

const BodySchema = SubmissionSchema.extend({
  /** What was done: a problem's plan step, and the products used for it (none for a hands-on
   *  step). `formData` holds the rest of the treatment form once — people, photo, note. */
  treatments: z.array(z.object({
    caseId: z.string().uuid(),
    stepId: z.string().min(1).max(100),
    products: z.array(z.string().max(20)).max(20),
  })).min(1).max(40),
}).refine((b) => new Set(b.treatments.map((t) => `${t.caseId}:${t.stepId}`)).size === b.treatments.length, { message: "treatments" });

/**
 * POST /api/submit-treatments — every treatment done at one tree, from one form (045).
 *
 * Each treatment is checked exactly as the one-problem form would be (same fields, products and
 * photo rules), then submit_tree_treatments saves one treat log per problem, all or nothing.
 * A refusal names its treatment (`caseId`, `stepId`) so the form can point at it.
 */
export async function POST(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const body = parsed.data;
  const checked = checkSubmission(body, userId);
  if (!checked.ok) return checked.response;
  const { token } = checked;
  if (!token.wholeTree) return NextResponse.json({ error: "token_invalid" }, { status: 400 });

  const [{ data: tree }, { data: rawDef }, handsOn] = await Promise.all([
    admin.from("trees").select("*").eq("tree_id", token.treeId).maybeSingle<DbTree>(),
    admin.from("task_definitions").select("*").eq("task_def_id", token.taskDefId).maybeSingle<DbTaskDefinition>(),
    handsOnSteps(admin),
  ]);
  if (!tree) return NextResponse.json({ error: "tree_not_found" }, { status: 404 });
  if (!rawDef) return NextResponse.json({ error: "task_not_found" }, { status: 404 });
  const taskDef = await hydrateTaskDef(admin, rawDef);

  const productField = taskDef.fields.find((f) => f.type === "product_picker")?.field_id;
  const shared = normalizeFormData(body.formData, taskDef.fields);
  if (productField) delete shared[productField]; // products belong to a treatment, not the form
  if (!photoFieldsAreOwn(shared, taskDef.fields, userId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const submittedAt = new Date();
  let gpsDistanceMeters: number | null = null;
  const treatments: Record<string, unknown>[] = [];
  for (const t of body.treatments) {
    // A hands-on step (040) has no product: none is asked for, and none is stored.
    const noProduct = handsOn.has(t.stepId);
    const formData = noProduct || !productField || t.products.length === 0 ? shared : { ...shared, [productField]: t.products };
    const result = validate({
      tree,
      taskDef: noProduct ? { ...taskDef, fields: withoutProduct(taskDef.fields) } : taskDef,
      qrValue: body.qrValue,
      qrScannedAt: new Date(token.qrScannedAt),
      formOpenedAt: new Date(token.formOpenedAt),
      submittedAt,
      gpsLat: body.gpsLat,
      gpsLong: body.gpsLong,
      gpsAccuracy: body.gpsAccuracy,
      formData,
    });
    if (result.status === "rejected") {
      return NextResponse.json({ error: "submission_rejected", ...result.rejection, caseId: t.caseId, stepId: t.stepId }, { status: 422 });
    }
    gpsDistanceMeters = result.gpsDistanceMeters;
    treatments.push({
      case_id: t.caseId, step_id: t.stepId, form_data: formData,
      validation_status: result.status, validation_flags: result.flags,
    });
  }

  const { data: result, error } = await admin.rpc("submit_tree_treatments", {
    p: { ...logRow({ token, taskDef, userId, submittedAt, body, gpsDistanceMeters }), treatments },
  });
  if (error || !result) {
    console.error("submit_tree_treatments failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (result.error) {
    const { case_id: caseId, step_id: stepId, ...rest } = result;
    return NextResponse.json({ ...rest, caseId, stepId }, { status: RPC_ERROR_STATUS[result.error] ?? 422 });
  }
  const flags = [...new Set(treatments.flatMap((t) => t.validation_flags as string[]))];
  return NextResponse.json({ logIds: result.log_ids, validationFlags: flags });
}
