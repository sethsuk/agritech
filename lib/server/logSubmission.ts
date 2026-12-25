import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyToken, type LogTokenPayload } from "@/lib/logToken";
import type { ValidationOutput } from "@/lib/validation";
import { isOwnPhotoUrl } from "@/lib/server/photos";
import type { DbTaskDefinition } from "@/types/database";

/**
 * What every form submission shares — submit-log (one record) and submit-treatments (all of a
 * tree's due treatments, 045): the request's common fields, the signed-token and photo checks,
 * the log row both RPCs take, and the status of each domain error.
 */
export const SubmissionSchema = z.object({
  logToken: z.string(),
  /** null = the form was opened without a scan (from a to-do on the worker home list). */
  qrValue: z.string().nullable(),
  gpsLat: z.number().nullable(),
  gpsLong: z.number().nullable(),
  gpsAccuracy: z.number().nonnegative().max(100000).nullable().optional(),
  formData: z.record(z.string(), z.unknown()),
  photoUrl: z.string().url().nullable().optional(),
  notesText: z.string().max(2000).nullable().optional(),
});
export type Submission = z.infer<typeof SubmissionSchema>;

/** Status for each domain error code submit_task_log (and the RPCs built on it) can return. */
export const RPC_ERROR_STATUS: Record<string, number> = {
  tree_not_found: 404,
  ribbon_in_use: 409,
  set_not_open: 409,
  fruit_count_exceeds_remaining: 422,
  invalid_fruit_count: 422,
  invalid_color: 422,
  empty_harvest: 422,
  invalid_problem_type: 422,
  problem_already_open: 409,
  problem_already_reported: 409,
  case_not_open: 409,
  invalid_step: 422,
  plan_not_open: 409,
  step_staff_only: 403,
  step_already_done: 409,
  step_not_started: 409,
  // 041: the bloom → harvest guide
  bloom_already_recorded: 409,
  no_bloom_recorded: 409,
  empty_ribbons: 422,
  invalid_stage: 422,
  // 042: everyone who did the work
  invalid_doer: 422,
};

/** The form's signed token, if it is this person's and its photo decision was followed. */
export function checkSubmission(body: Submission, userId: string):
  | { ok: true; token: LogTokenPayload }
  | { ok: false; response: NextResponse } {
  const refuse = (error: string, status: number) => ({ ok: false as const, response: NextResponse.json({ error }, { status }) });

  const verified = verifyToken(body.logToken);
  if (!verified.ok) return verified.reason === "expired" ? refuse("token_expired", 410) : refuse("token_invalid", 400);
  const token = verified.payload;
  if (token.workerId !== userId) return refuse("token_invalid", 403);

  // Enforce the photo decision the server made when the form was opened.
  if (token.photoRequired && !body.photoUrl) return refuse("photo_required", 400);
  // Only accept photos from this worker's own folder in our bucket — not arbitrary URLs.
  if (body.photoUrl && !isOwnPhotoUrl(body.photoUrl, userId)) return refuse("bad_request", 400);
  return { ok: true, token };
}

/** The part of a submit_task_log payload that doesn't depend on what the record is about. */
export function logRow({ token, taskDef, userId, submittedAt, body, gpsDistanceMeters }: {
  token: LogTokenPayload;
  taskDef: Pick<DbTaskDefinition, "task_type">;
  userId: string;
  submittedAt: Date;
  body: Submission;
  gpsDistanceMeters: ValidationOutput["gpsDistanceMeters"];
}) {
  return {
    tree_id: token.treeId,
    task_def_id: token.taskDefId,
    task_type: taskDef.task_type,
    worker_id: userId,
    submission_id: token.submissionId ?? null,
    submitted_at: submittedAt.toISOString(),
    form_opened_at: token.formOpenedAt,
    qr_scanned_at: token.qrScannedAt,
    qr_value: body.qrValue ?? "", // "" = opened without a scan (task_logs.qr_value is NOT NULL)
    gps_lat: body.gpsLat,
    gps_long: body.gpsLong,
    gps_accuracy_m: body.gpsAccuracy != null ? Math.min(Math.round(body.gpsAccuracy * 10) / 10, 99999.9) : null,
    gps_delta_meters: gpsDistanceMeters !== null ? Math.min(gpsDistanceMeters, 999999.99) : null,
    photo_required: token.photoRequired,
    photo_requirement_reason: token.photoRequirementReason,
    photo_audit_selection_seed: token.auditSeed || null,
    photo_url: body.photoUrl ?? null,
    notes_text: body.notesText ?? null,
  };
}
