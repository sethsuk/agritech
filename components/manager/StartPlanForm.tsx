"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { qk } from "@/lib/client/queries";
import { parseZoneKey } from "@/lib/treeId";
import { todayBkk } from "@/lib/time";
import { DateInputDMY, type DateInputState } from "@/components/DateInputDMY";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { formatDate } from "@/lib/time";

/**
 * Start the post-harvest plan (030) by hand: for one tree (`treeId`) or a whole zone side
 * (`zones` to pick from: zone key → active tree count). Day 0 = the last harvest date, never in
 * the future. Plans normally start by themselves from a logged last pick — this is for trees
 * picked without one. A whole zone asks for confirmation first (one tap = hundreds of plans).
 */
export function StartPlanForm({ treeId, zones }: { treeId?: string; zones?: Record<string, number> }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const [day0, setDay0] = useState<DateInputState>({ iso: todayBkk(), problem: null });
  const [zone, setZone] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  function requestStart() {
    if (!day0.iso) {
      toast.error(day0.problem === "dateInFuture" ? tr("err_invalid_day0") : tr(day0.problem ?? "dateIncomplete"));
      return;
    }
    if (treeId) start();
    else setConfirming(true);
  }

  async function start() {
    setConfirming(false);
    if (!day0.iso) {
      toast.error(day0.problem === "dateInFuture" ? tr("err_invalid_day0") : tr(day0.problem ?? "dateIncomplete"));
      return;
    }
    const z = parseZoneKey(zone);
    if (!treeId && !z) return;
    setSaving(true);
    try {
      const r = await api<{ started: number; skipped: number }>("/api/manager/plans", {
        method: "POST",
        json: treeId ? { day0: day0.iso, treeId } : { day0: day0.iso, zone: z!.zone, side: z!.side },
      });
      toast.success(tr("planStartedToast", { n: r.started, skipped: r.skipped }));
      queryClient.invalidateQueries({ queryKey: qk.plans });
      if (treeId) queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="start-plan-form">
      <p className="text-xs text-muted">{tr("planStartHint")}</p>
      <label className="block text-sm font-semibold text-body">
        {tr("planDay0Label")}
        <div className="mt-1"><DateInputDMY value={day0.iso ?? ""} onChange={setDay0} invalid={!!day0.problem} /></div>
      </label>
      {!treeId && (
        <select aria-label={tr("planStartZonePick")} value={zone} onChange={(e) => setZone(e.target.value)}
          className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm">
          <option value="">{tr("planStartZonePick")}</option>
          {Object.keys(zones ?? {}).sort().map((zk) => <option key={zk} value={zk}>{zk} ({zones![zk]})</option>)}
        </select>
      )}
      <button type="button" onClick={requestStart} disabled={saving || (!treeId && !zone)}
        className="h-11 w-full rounded-lg bg-primary text-sm font-semibold text-white active:bg-primary-press disabled:opacity-50">
        {treeId ? tr("planStartTreeButton") : tr("planStartZoneButton", { zone: zone || "…" })}
      </button>
      <ConfirmDialog
        open={confirming}
        title={tr("planStartTitle")}
        message={tr("planStartZoneConfirm", { n: zones?.[zone] ?? 0, zone, date: day0.iso ? formatDate(day0.iso, lang) : "" })}
        confirmLabel={tr("planStartZoneButton", { zone })}
        onConfirm={start}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
