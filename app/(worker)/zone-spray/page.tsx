"use client";

import { Suspense, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { invalidateSprayedTrees, useTaskDefs, useToday } from "@/lib/client/queries";
import { zoneKey } from "@/lib/treeId";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { ProductPicker } from "@/components/worker/ProductPicker";
import { PhotoSet } from "@/components/worker/PhotoSet";
import { NumericCounter } from "@/components/worker/NumericCounter";
import { FormField } from "@/components/FormField";
import { SelectedCheck } from "@/components/worker/SelectedCheck";
import { SPRAY_KINDS, TREATING_KINDS, type SprayKind } from "@/lib/zoneSprayKinds";

const UNITS = [
  { value: "g", th: "กรัม" }, { value: "kg", th: "กก." }, { value: "cc", th: "ซีซี" }, { value: "L", th: "ลิตร" },
] as const;

/**
 * Zone spray (031): one record for a whole zone side, or some of its rows — no scanning tree
 * by tree (farm request). Reached from a zone's "Spray" button on /today with ?zone= (and
 * optionally ?kind=, comma-separated). Any number of the farm's 8 spray kinds can be ticked —
 * they're often mixed in one tank (032). A root rot / leafhopper spray also records the
 * treatment on those open cases. Seriously ill trees are still logged one by one.
 */
export default function ZoneSprayPage() {
  return (
    <Suspense>
      <ZoneSprayForm />
    </Suspense>
  );
}

function ZoneSprayForm() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const today = useToday();
  const defs = useTaskDefs();
  const submissionId = useRef(crypto.randomUUID());

  const zones = today.data?.watering ?? [];
  const productOptions = useMemo(() => defs.data?.find((d) => d.task_def_id === "problem_treat_v1")
    ?.fields.find((f) => f.type === "product_picker")?.options ?? [], [defs.data]);

  const [zone, setZone] = useState<string>(params.get("zone") ?? "");
  const [kinds, setKinds] = useState<SprayKind[]>(() => {
    const asked = (params.get("kind") ?? "").split(",");
    return SPRAY_KINDS.map((k) => k.kind).filter((k) => asked.includes(k));
  });
  // Keep the farm's order, so the same picks always store the same list.
  const toggleKind = (k: SprayKind) => setKinds((cur) =>
    SPRAY_KINDS.map((x) => x.kind).filter((x) => (x === k ? !cur.includes(k) : cur.includes(x))));
  // The shelf products listed under the ticked kinds come first (products.spray_kinds, 033).
  const kindProducts = useMemo(() => productOptions
    .filter((o) => o.kinds?.some((k) => (kinds as string[]).includes(k))).map((o) => o.value), [productOptions, kinds]);
  const [someRows, setSomeRows] = useState(false);
  const [rowFrom, setRowFrom] = useState("");
  const [rowTo, setRowTo] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [amount, setAmount] = useState<number | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const from = Number(rowFrom), to = Number(rowTo);
  const rowsOk = !someRows || (Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from);
  // A product is required ("no product" counts), as on the treatment form: the spray's
  // treatment logs must pass that form's checks if they're ever corrected.
  const ready = !!zone && kinds.length > 0 && rowsOk && products.length > 0 && photos.length > 0 && !saving;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    const z = zones.find((w) => zoneKey(w.zone, w.side) === zone);
    if (!z) return;
    setSaving(true);
    try {
      const r = await api<{ trees: number | null; treated: number | null }>("/api/zone-sprays", {
        method: "POST",
        json: {
          zone: z.zone, side: z.side, rowFrom: someRows ? from : null, rowTo: someRows ? to : null, sprayKinds: kinds,
          products, amount, unit, photoUrls: photos, note: note.trim() || null, submissionId: submissionId.current,
        },
      });
      toast.success(tr("zoneSprayDone", { trees: r.trees ?? 0, treated: r.treated ?? 0 }));
      invalidateSprayedTrees(queryClient);
      router.replace("/today");
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang));
    } finally {
      setSaving(false);
    }
  }

  const input = "h-12 w-full rounded-lg border border-line bg-surface px-4 text-base focus:border-primary focus:outline-none";
  return (
    <div className="flex min-h-dvh flex-col">
      <WorkerHeader variant="back" title={tr("zoneSprayTitle")} onBack={() => router.push("/today")} />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        <p className="mb-4 rounded-lg bg-status-tint p-3 text-sm text-status-ink">{tr("zoneSprayHint")}</p>
        <form onSubmit={submit} className="space-y-4" data-testid="zone-spray-form">
          <FormField htmlFor="zs-zone" label={tr("zoneSprayZone")} required>
            <div id="zs-zone" className="flex flex-wrap gap-2" role="group" aria-label={tr("zoneSprayZone")}>
              {zones.map((w) => {
                const k = zoneKey(w.zone, w.side);
                return (
                  <button key={k} type="button" aria-pressed={zone === k} onClick={() => setZone(k)}
                    className={`h-12 min-w-16 rounded-lg px-4 text-base font-semibold ${zone === k ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"}`}>
                    {k}
                  </button>
                );
              })}
            </div>
          </FormField>
          <FormField htmlFor="zs-kind" label={tr("sprayKindLabel")} required hint={kinds.some((k) => TREATING_KINDS.includes(k)) ? tr("sprayKindTreatsHint") : undefined}>
            <p className="mb-2 text-sm text-muted">{tr("sprayKindPickAll")}</p>
            <div id="zs-kind" className="grid grid-cols-2 gap-2" role="group" aria-label={tr("sprayKindLabel")}>
              {SPRAY_KINDS.map((k) => {
                const on = kinds.includes(k.kind);
                return (
                  <button key={k.kind} type="button" role="checkbox" aria-checked={on} onClick={() => toggleKind(k.kind)}
                    className={`relative min-h-14 rounded-lg px-3 pr-9 text-left text-base font-semibold ${on ? "bg-primary-tint ring-2 ring-primary text-primary-ink" : "border border-line bg-surface-alt text-body"}`}>
                    {on && <SelectedCheck />}
                    <span aria-hidden>{k.icon}</span> {tr(`sprayKind_${k.kind}`)}
                  </button>
                );
              })}
            </div>
          </FormField>
          <div className="space-y-3">
            <div className="flex gap-2" role="group" aria-label={tr("zoneSprayRows")}>
              {[false, true].map((v) => (
                <button key={String(v)} type="button" aria-pressed={someRows === v} onClick={() => setSomeRows(v)}
                  className={`h-12 flex-1 rounded-lg text-base font-semibold ${someRows === v ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"}`}>
                  {v ? tr("zoneSpraySomeRows") : tr("zoneSprayWholeOption")}
                </button>
              ))}
            </div>
            {someRows && (
              <div className="grid grid-cols-2 gap-3">
                <FormField htmlFor="zs-from" label={tr("zoneSprayRowFrom")} required>
                  <input id="zs-from" type="number" inputMode="numeric" min={1} value={rowFrom} onChange={(e) => setRowFrom(e.target.value)} className={input} />
                </FormField>
                <FormField htmlFor="zs-to" label={tr("zoneSprayRowTo")} required>
                  <input id="zs-to" type="number" inputMode="numeric" min={1} value={rowTo} onChange={(e) => setRowTo(e.target.value)} className={input} />
                </FormField>
              </div>
            )}
          </div>
          <div className="rounded-lg border border-line bg-surface p-4">
            <p id="zs-products" className="mb-3 text-lg font-semibold text-body">🧴 {tr("productsUsedLabel")} <span className="text-warning-ink">*</span></p>
            <ProductPicker labelledBy="zs-products" options={productOptions} value={products} onChange={setProducts}
              suggested={kindProducts} suggestedLabel={tr("suggestedForKinds")} />
          </div>
          <div className="rounded-lg border border-line bg-surface p-4">
            <p className="mb-3 text-lg font-semibold text-body">⚖️ {tr("amountUsedLabel")}</p>
            <NumericCounter value={amount} min={0} max={10000} step={0.5} onChange={(v) => setAmount(v)} />
            <div className="mt-3 flex gap-2" role="group" aria-label={tr("amountUsedLabel")}>
              {UNITS.map((u) => (
                <button key={u.value} type="button" aria-pressed={unit === u.value} onClick={() => setUnit(unit === u.value ? null : u.value)}
                  className={`h-11 flex-1 rounded-lg text-sm font-semibold ${unit === u.value ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"}`}>
                  {u.value}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-4" role="group" aria-labelledby="zs-photos">
            <p id="zs-photos" className="mb-3 text-lg font-semibold text-body">📸 {tr("zoneSprayPhotos")} <span className="text-warning-ink">*</span></p>
            <PhotoSet max={4} value={photos} onChange={setPhotos} />
          </div>
          <FormField htmlFor="zs-note" label={tr("zoneSprayNote")}>
            <textarea id="zs-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-base focus:border-primary focus:outline-none" />
          </FormField>
          <button type="submit" disabled={!ready}
            className="h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white active:bg-primary-press disabled:bg-surface-press disabled:text-muted">
            {saving ? tr("submitting") : tr("submitButton")}
          </button>
        </form>
      </main>
    </div>
  );
}
