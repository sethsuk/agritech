"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import type { WorkerRow } from "@/lib/client/queries";
import { formatAvgCompletion, formatFlagRate, type ReliabilityWindow } from "@/lib/derived/reliability";

/**
 * One person's work stats as cards — records, "needs review" rate and average time, last
 * 90 days with all-time in brackets — plus the problem jobs they were ticked on (042). Used by the
 * Workers list (phones) and the Staff page (supervisors and admins log work too, 027).
 */
export function WorkerStatsGrid({ w }: { w: Pick<WorkerRow, "reliability" | "jobs"> }) {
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
      {w.jobs.total > 0 && <JobCount w={w} />}
    </>
  );
}

/** "🧰 Problem jobs: 5 (12)" — treatments/checks the person was ticked on, 90 days (all time). */
export function JobCount({ w }: { w: Pick<WorkerRow, "jobs"> }) {
  const { tr } = useT();
  return (
    <p data-testid="worker-jobs" className="mt-2 text-xs font-semibold text-body sm:mt-0">
      🧰 {tr("workerJobs", { n: w.jobs.recent, m: w.jobs.total })}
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
