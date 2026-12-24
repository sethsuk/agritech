import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFieldWork } from "@/lib/auth/gate";
import { inScope } from "@/lib/auth/scope";
import { loadCatalog, PRODUCT_NONE, PRODUCT_OTHER } from "@/lib/server/taskDefs";
import { isOwnPhotoUrl } from "@/lib/server/photos";
import { personName } from "@/lib/personName";
import { SPRAY_KIND_VALUES } from "@/lib/zoneSprayKinds";

const BodySchema = z.object({
  zone: z.string().regex(/^[A-Z]{1,3}$/),
  side: z.enum(["L", "R", "N", ""]),
  /** Both null = the whole zone side. */
  rowFrom: z.number().int().min(1).max(999).nullable(),
  rowTo: z.number().int().min(1).max(999).nullable(),
  /** The farm's spray kinds — any number mixed in one tank (032); root rot / leafhopper also
   *  treat those open cases. */
  sprayKinds: z.array(z.enum(SPRAY_KIND_VALUES)).max(SPRAY_KIND_VALUES.length).optional(),
  /** One kind (031's form, from a page loaded before 032). */
  sprayKind: z.enum(SPRAY_KIND_VALUES).nullable().optional(),
  /** Before kinds: the problem it was sprayed for (treats that problem's cases). */
  problemTypeId: z.string().max(60).nullable().optional(),
  products: z.array(z.string().max(20)).max(20),
  /** No longer asked (farm, Dec 2026: only the product matters); still accepted from a page
   *  loaded before that change. */
  amount: z.number().min(0).max(10000).nullable().optional(),
  unit: z.enum(["g", "kg", "cc", "L"]).nullable().optional(),
  photoUrls: z.array(z.string().url()).min(1).max(4),
  note: z.string().trim().max(1000).nullable().optional(),
  submissionId: z.string().uuid(),
}).refine((b) => (b.rowFrom === null) === (b.rowTo === null) && (b.rowFrom === null || b.rowTo! >= b.rowFrom), { message: "rows" })
  .refine((b) => !!b.sprayKinds?.length || !!b.sprayKind || !!b.problemTypeId, { message: "kind" });

const ERROR_STATUS: Record<string, number> = { invalid_problem_type: 422, invalid_spray_kind: 422, no_trees_in_range: 422 };

/**
 * POST /api/zone-sprays — log one spray for a zone side, or a row range of it (031): no
 * scanning tree by tree. A root rot / leafhopper spray also counts as the due treatment of
 * those open cases on the covered trees (owner's ruling). Returns { sprayId, trees, treated }.
 */
export async function POST(request: Request) {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId } = gate;
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const b = parsed.data;

  // Same rules as a treatment form: register products (plus "none"/"other"), no repeats, and
  // photos only from this worker's own uploads.
  const catalog = await loadCatalog(admin);
  const allowed = new Set([...catalog.products.map((p) => p.product_id), PRODUCT_NONE, PRODUCT_OTHER]);
  if (b.products.length === 0) {
    return NextResponse.json({ error: "submission_rejected", code: "field_required", field: "product" }, { status: 422 });
  }
  if (b.products.some((p) => !allowed.has(p)) || new Set(b.products).size !== b.products.length
      || (b.products.length > 1 && b.products.includes(PRODUCT_NONE))) {
    return NextResponse.json({ error: "submission_rejected", code: "field_invalid_option", field: "product" }, { status: 422 });
  }
  if (b.photoUrls.some((u) => !isOwnPhotoUrl(u, userId)) || new Set(b.photoUrls).size !== b.photoUrls.length) {
    return NextResponse.json({ error: "photo_invalid" }, { status: 400 });
  }

  const { data, error } = await admin.rpc("log_zone_spray", {
    p: {
      zone: b.zone, side: b.side, row_from: b.rowFrom, row_to: b.rowTo, spray_kinds: b.sprayKinds?.length ? b.sprayKinds : b.sprayKind ? [b.sprayKind] : [],
      problem_type_id: b.problemTypeId ?? null,
      products: b.products, amount: b.amount ?? null, unit: b.unit ?? null, photo_urls: b.photoUrls,
      note: b.note || null, worker_id: userId, sprayed_at: new Date().toISOString(), submission_id: b.submissionId,
    },
  });
  if (error || !data) {
    console.error("log_zone_spray failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  if (data.error) return NextResponse.json(data, { status: ERROR_STATUS[data.error as string] ?? 422 });
  return NextResponse.json({ sprayId: data.spray_id, trees: data.trees ?? null, treated: data.treated ?? null, duplicate: !!data.duplicate });
}

/** GET /api/zone-sprays — the last 14 days' sprays (newest first), for /today and supervisors. */
export async function GET() {
  const gate = await requireFieldWork();
  if (!gate.ok) return gate.response;
  const { admin, userId, role, scope } = gate;
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data, error } = await admin.from("zone_sprays")
    .select("spray_id, zone, side, row_from, row_to, whole_zone, spray_kind, spray_kinds, problem_type_id, products, amount, unit, photo_urls, note, worker_id, sprayed_at, voided_at, workers(users!worker_id(display_name, display_name_en))")
    .gte("sprayed_at", since).order("sprayed_at", { ascending: false }).limit(100);
  if (error) {
    console.error("zone sprays load failed:", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const sprays = (data ?? []).map((s) => {
    const users = (s.workers as unknown as { users: { display_name: string; display_name_en: string | null } | null } | null)?.users;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(s.sprayed_at));
    return {
      ...s, workers: undefined, worker_name: personName(users),
      // Undo: whoever logged it, on the same Bangkok day — or staff any time (a supervisor
      // only in their own zones).
      canUndo: !s.voided_at && ((role !== "worker" && inScope(s, scope)) || (s.worker_id === userId && day === today)),
    };
  });
  return NextResponse.json({ sprays });
}
