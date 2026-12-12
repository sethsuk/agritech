"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import type { WorkSummary } from "@/lib/derived/workSummary";

/** A big number with its label; amber when it needs attention. */
function Stat({ value, label, warn = false, testId }: { value: string | number; label: string; warn?: boolean; testId?: string }) {
  return (
    <div className={`rounded-lg px-3 py-2 ${warn ? "bg-warning-tint" : "bg-surface-alt"}`} data-testid={testId}>
      <p className={`text-2xl font-bold ${warn ? "text-warning-ink" : "text-ink"}`}>{value}</p>
      <p className={`text-xs ${warn ? "text-warning-ink" : "text-muted"}`}>{label}</p>
    </div>
  );
}

/**
 * The daily work report summed up (farm request, Dec 2026): work done in the period on the
 * left, what is outstanding now on the right, then who did what. On /work, above the zone cards.
 */
export function WorkSummaryCard({ summary: s, span }: { summary: WorkSummary; span: "day" | "week" }) {
  const { tr } = useT();
  return (
    <section className="mb-4 rounded-lg border-2 border-primary bg-surface p-4" data-testid="work-summary" aria-labelledby="work-summary-heading">
      <h2 id="work-summary-heading" className="mb-3 text-lg font-bold text-ink">
        📊 {tr(span === "week" ? "workSummaryTitleWeek" : "workSummaryTitleDay")}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 text-base font-semibold text-primary-ink">✓ {tr("workSummaryDone", { n: s.done })}</h3>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={`${s.wateredSlots}/${s.wateringSlots}`} label={`💧 ${tr(span === "week" ? "workSummaryWateredZoneDays" : "workSummaryWateredZones")}`}
              warn={s.wateredSlots < s.wateringSlots} testId="work-summary-watered" />
            <Stat value={s.sprays} label={`🚿 ${tr("workSummarySprays")}`} />
            <Stat value={s.records} label={`📝 ${tr("workSummaryRecords", { trees: s.recordTrees })}`} testId="work-summary-records" />
          </div>
        </div>
        <div>
          <h3 className={`mb-2 text-base font-semibold ${s.pending > 0 ? "text-warning-ink" : "text-primary-ink"}`}>
            ⏳ {tr("workSummaryPending", { n: s.pending })}
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={s.problemTodos} label={`🩺 ${tr("workSummaryProblemTodos")}`} testId="work-summary-problem-todos" />
            <Stat value={s.planTodos} label={`🌱 ${tr("workSummaryPlanTodos")}`} />
            <Stat value={s.overdue} label={`⏰ ${tr("workOverdue")}`} warn={s.overdue > 0} testId="work-summary-overdue" />
          </div>
          <p className="mt-1 text-xs text-muted">{tr("workPendingHint")}</p>
        </div>
      </div>

      {s.notWateredZones.length > 0 && (
        <p className="mt-3 rounded-lg bg-warning-tint p-2 text-sm font-semibold text-warning-ink" data-testid="work-summary-not-watered">
          💧 {tr("workSummaryNotWatered", { zones: s.notWateredZones.join(", ") })}
        </p>
      )}

      <div className="mt-4">
        <h3 className="mb-1 text-base font-semibold text-ink">👷 {tr("workSummaryByWorker")}</h3>
        {s.byWorker.length === 0 ? <p className="text-sm text-muted">{tr("workSummaryNobody")}</p> : (
          <ul className="divide-y divide-line text-sm" data-testid="work-summary-workers">
            {s.byWorker.map((w) => (
              <li key={w.name} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate font-semibold text-body">{w.name}</span>
                <span className="flex-shrink-0 text-muted">
                  {[w.records && `📝 ${w.records}`, w.watering && `💧 ${w.watering}`, w.sprays && `🚿 ${w.sprays}`].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
