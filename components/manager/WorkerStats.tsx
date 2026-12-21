"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import type { WorkerRow } from "@/lib/client/queries";
import { formatAvgCompletion, formatFlagRate, type ReliabilityWindow } from "@/lib/derived/reliability";

/**
 * One person's work stats as cards — records, "needs review" rate and average time, last
 * 90 days with all-time in brackets — plus the live problems assigned to them. Used by the
 * Workers list (phones) and the Staff page (supervisors and admins log work too, 027).
 */
export function WorkerStatsGrid({ w }: { w: Pick<WorkerRow, "reliability" | "problemLoad"> }) {
  const { tr } = useT();
  return (
    <>
      {w.reliability.allTime.logsTotal === 0 ? (
        <p className="mt-2 text-xs text-muted">{tr("noDataYet")}</p>
      ) : (
        <dl data-testid="worker-stats" className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Metric label={tr("totalLogsPrefix")} value={String(w.reliability.recent.logsTotal)} sub={String(w.reliability.allTime.logsTotal)} />
          <Metric label={tr("flagRatePrefix")} value={formatFlagRate(w.reliability.recent)} sub={formatFlagRate(w.reliability.allTime)} />
          <Metric label={tr("avgPrefix")} value={secs(w.reliability.recent, tr("secondsUnit"))} sub={secs(w.reliability.allTime, tr("secondsUnit"))} />
        </dl>
      )}
      {w.problemLoad.assigned > 0 && <ProblemLoad w={w} />}
    </>
  );
}

/** "📋 3 problems · ⏰ 1 overdue" — the live problems assigned to the person (037). */
export function ProblemLoad({ w }: { w: Pick<WorkerRow, "problemLoad"> }) {
  const { tr } = useT();
  return (
    <p data-testid="worker-problem-load" className={`mt-2 text-xs font-semibold sm:mt-0 ${w.problemLoad.overdue > 0 ? "text-warning-ink" : "text-body"}`}>
      {tr("workerProblemLoad", { n: w.problemLoad.assigned, m: w.problemLoad.overdue })}
    </p>
  );
}

export const secs = (w: ReliabilityWindow, unit: string) => {
  const v = formatAvgCompletion(w);
  return v === "—" ? v : `${v} ${unit}`;
};

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg bg-surface-alt px-2 py-2">
      <dt className="text-[11px] leading-tight text-muted">{label}</dt>
      <dd className="mt-0.5 text-base font-bold text-ink">{value}</dd>
      <dd className="text-[11px] text-muted opacity-80">({sub})</dd>
    </div>
  );
}
