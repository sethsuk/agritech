import { beforeAll, describe, expect, it } from "vitest";
import { signToken, verifyToken, type LogTokenPayload } from "@/lib/logToken";

const base: LogTokenPayload = {
  workerId: "w1", treeId: "AL1-1", taskDefId: "treatment_application_v1",
  photoRequired: true, photoRequirementReason: "task_default", auditSeed: "",
  formOpenedAt: "2026-12-04T03:00:00.000Z", qrScannedAt: "2026-12-04T02:59:00.000Z",
  submissionId: "00000000-0000-4000-8000-000000000001",
  caseId: "00000000-0000-4000-8000-0000000000aa", stepId: "00000000-0000-4000-8000-0000000000bb", occurrence: 2,
  expiresAt: "2999-01-01T00:00:00.000Z",
};

describe("log token: case step binding", () => {
  beforeAll(() => { process.env.LOG_TOKEN_SECRET = "x".repeat(40); });

  it("round-trips the case, step and occurrence", () => {
    const v = verifyToken(signToken(base));
    expect(v.ok && [v.payload.caseId, v.payload.stepId, v.payload.occurrence]).toEqual([base.caseId, base.stepId, 2]);
  });

  it("rejects a token whose step or occurrence was changed", () => {
    const [data, sig] = signToken(base).split(".");
    const forged = { ...JSON.parse(Buffer.from(data, "base64url").toString()), occurrence: 0 };
    const token = `${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}`;
    expect(verifyToken(token)).toEqual({ ok: false, reason: "invalid" });
  });
});
