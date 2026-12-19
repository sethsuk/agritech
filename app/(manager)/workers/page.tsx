"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { useT } from "@/lib/i18n/LanguageContext";
import { useWorkers, type WorkerRow } from "@/lib/client/queries";
import { formatAvgCompletion, formatFlagRate, type ReliabilityWindow } from "@/lib/derived/reliability";
import { chipClass, TRUST_TIER } from "@/lib/ui/badges";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { personName } from "@/lib/personName";
import { useStaffViewer } from "@/components/manager/StaffContext";
import { isAccountAdmin } from "@/lib/auth/hierarchy";

export default function WorkersPage() {
  return (
    <Suspense>
      <Workers />
    </Suspense>
  );
}

/**
 * Every worker with live reliability (worker_stats view), loaded once and cached.
 * Deactivated workers are kept (their history matters) behind a filter, so they can be
 * found and reactivated — they used to vanish from the UI entirely.
 */
function Workers() {
  const { tr } = useT();
  const params = useSearchParams();
  const workers = useWorkers();
  const showInactive = params.get("inactive") === "1";
  // Teams (owner, Dec 2026): owners and admins see everyone and can filter by team
  // (?team=<supervisor id>|none); a supervisor's list is already just their team (the API).
  const viewer = useStaffViewer();
  const seesTeams = isAccountAdmin(viewer?.role);
  const team = seesTeams ? params.get("team") : null;
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value === null) next.delete(key); else next.set(key, value);
    replaceQuery(next);
  };

  // Supervisors have a workers row too (so they can log work) but are managed on their own page.
  const supervisors = (workers.data ?? []).filter((w) => w.users?.role === "manager" && w.active);
  const nameOf = new Map(supervisors.map((s) => [s.worker_id, personName(s.users)]));
  const all = (workers.data ?? []).filter((w) => w.users?.role === "worker");
  const inTeam = (w: WorkerRow) => !team || (team === "none" ? !w.supervisor_id : w.supervisor_id === team);
  const visible = all.filter((w) => w.active !== showInactive && inTeam(w));
  const inactiveCount = all.filter((w) => !w.active && inTeam(w)).length;
  const teamName = (w: WorkerRow) => (w.supervisor_id && nameOf.get(w.supervisor_id)) || null;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">{tr("navWorkers")}{workers.data ? ` (${visible.length})` : ""}</h1>
          <RefreshBar updatedAt={workers.dataUpdatedAt || undefined} fetching={workers.isFetching} onRefresh={() => workers.refetch()} />
        </div>
        <Link
          href="/workers/new"
          className="flex h-11 flex-shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white active:bg-primary-press"
        >
          {tr("addWorkerButton")}
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" aria-pressed={!showInactive} onClick={() => setParam("inactive", null)} className={chipClass(!showInactive)}>
          {tr("filterActive")}
        </button>
        <button type="button" aria-pressed={showInactive} onClick={() => setParam("inactive", "1")} className={chipClass(showInactive)}>
          {tr("filterInactive")}{workers.data ? ` (${inactiveCount})` : ""}
        </button>
      </div>
      {seesTeams && supervisors.length > 0 && (
        <label className="mb-4 flex items-center gap-2 text-sm font-semibold text-body">
          <span className="inline-flex items-center gap-1">👥 {tr("teamLabel")} <InfoTip text={tr("help_team")} /></span>
          <select value={team ?? ""} onChange={(e) => setParam("team", e.target.value || null)} data-testid="workers-team-filter"
            className="h-11 rounded-lg border border-line bg-surface px-3 text-base font-normal">
            <option value="">{tr("teamAll")}</option>
            {supervisors.map((s) => <option key={s.worker_id} value={s.worker_id}>{tr("teamOf", { name: personName(s.users) })}</option>)}
            <option value="none">{tr("noTeam")}</option>
          </select>
        </label>
      )}

      {workers.isError && !workers.data && <ErrorState error={workers.error} onRetry={() => workers.refetch()} />}
      {workers.isPending && (
        <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-lg bg-surface-alt" />)}</div>
      )}
      {workers.data && visible.length === 0 && (
        <div className="rounded-lg border border-line bg-surface p-8 text-center text-muted">{tr("noWorkersYet")}</div>
      )}

      {/* Mobile: cards */}
      <ul className="space-y-3 sm:hidden">
        {visible.map((w) => (
          <li key={w.worker_id}>
            <Link href={`/workers/${w.worker_id}`} className="block rounded-lg border border-line bg-surface p-4 active:bg-surface-alt">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-ink">{personName(w.users)}</p>
                <TierBadge w={w} />
              </div>
              {seesTeams && <TeamLine name={teamName(w)} />}
              {w.reliability.allTime.logsTotal === 0 ? (
                <p className="mt-2 text-xs text-muted">{tr("noDataYet")}</p>
              ) : (
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <Metric label={tr("totalLogsPrefix")} value={String(w.reliability.recent.logsTotal)} sub={String(w.reliability.allTime.logsTotal)} />
                  <Metric label={tr("flagRatePrefix")} value={formatFlagRate(w.reliability.recent)} sub={formatFlagRate(w.reliability.allTime)} />
                  <Metric label={tr("avgPrefix")} value={secs(w.reliability.recent, tr("secondsUnit"))} sub={secs(w.reliability.allTime, tr("secondsUnit"))} />
                </dl>
              )}
              {w.problemLoad.assigned > 0 && <ProblemLoad w={w} />}
            </Link>
          </li>
        ))}
      </ul>
      {visible.length > 0 && (
        <p className="mt-2 text-xs text-muted sm:hidden">
          {tr("reliabilityRecent")} · <span className="opacity-70">({tr("reliabilityAllTime")})</span>
        </p>
      )}

      {/* Desktop: table */}
      {visible.length > 0 && (
        <div className="hidden overflow-hidden rounded-lg border border-line bg-surface sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-3 font-semibold">{tr("colName")}</th>
                {seesTeams && <th className="px-4 py-3 font-semibold">👥 {tr("teamLabel")}</th>}
                <Th label={tr("colTotalLogs")} />
                <Th label={tr("colFlagRate")} help={tr("help_flagRate")} />
                <Th label={tr("colAvgTime")} help={tr("help_avgTime")} />
                <th className="px-4 py-3 font-semibold">🩺 {tr("navProblems")}</th>
                <th className="px-4 py-3 font-semibold">
                  <span className="inline-flex items-center gap-1">{tr("colTrustTier")} <InfoTip text={tr("help_trustTier")} /></span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((w) => (
                <tr key={w.worker_id} className="border-b border-line last:border-0 hover:bg-surface-alt">
                  <td className="px-4 py-3 font-semibold text-ink">
                    <Link href={`/workers/${w.worker_id}`} className="block hover:underline">{personName(w.users)}</Link>
                  </td>
                  {seesTeams && <td className="px-4 py-3"><TeamLine name={teamName(w)} /></td>}
                  <Pair a={String(w.reliability.recent.logsTotal)} b={String(w.reliability.allTime.logsTotal)} />
                  <Pair a={formatFlagRate(w.reliability.recent)} b={formatFlagRate(w.reliability.allTime)} />
                  <Pair a={secs(w.reliability.recent, tr("secondsUnit"))} b={secs(w.reliability.allTime, tr("secondsUnit"))} />
                  <td className="px-4 py-3">
                    {w.problemLoad.assigned > 0
                      ? <Link href={`/problems?worker=${w.worker_id}`} className="hover:underline"><ProblemLoad w={w} /></Link>
                      : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-4 py-3"><TierBadge w={w} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** "📋 3 problems · ⏰ 1 overdue" — the live problems assigned to the worker (037). */
function ProblemLoad({ w }: { w: WorkerRow }) {
  const { tr } = useT();
  return (
    <p data-testid="worker-problem-load" className={`mt-2 text-xs font-semibold sm:mt-0 ${w.problemLoad.overdue > 0 ? "text-warning-ink" : "text-body"}`}>
      {tr("workerProblemLoad", { n: w.problemLoad.assigned, m: w.problemLoad.overdue })}
    </p>
  );
}

/** "👥 Mongkol's team", or a warning when the worker has no team yet. */
function TeamLine({ name }: { name: string | null }) {
  const { tr } = useT();
  return (
    <p data-testid="worker-team" className={`mt-1 text-xs sm:mt-0 ${name ? "text-body" : "font-semibold text-warning-ink"}`}>
      {name ? `👥 ${tr("teamOf", { name })}` : `⚠️ ${tr("noTeam")}`}
    </p>
  );
}

const secs = (w: ReliabilityWindow, unit: string) => {
  const v = formatAvgCompletion(w);
  return v === "—" ? v : `${v} ${unit}`;
};

function TierBadge({ w }: { w: WorkerRow }) {
  const { tr } = useT();
  const tier = TRUST_TIER[w.trust_tier];
  return tier ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tier.className}`}>{tr(tier.key)}</span> : null;
}

function Th({ label, help }: { label: string; help?: string }) {
  const { tr } = useT();
  return (
    <th className="px-4 py-3 font-semibold">
      <span className="inline-flex items-center gap-1">{label}{help && <InfoTip text={help} label={label} />}</span>
      <span className="block font-normal opacity-70">{tr("reliabilityRecent")} / {tr("reliabilityAllTime")}</span>
    </th>
  );
}

function Pair({ a, b }: { a: string; b: string }) {
  return (
    <td className="px-4 py-3 text-muted">
      <span className="text-ink">{a}</span>
      <span className="ml-1.5 text-xs opacity-70">/ {b}</span>
    </td>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg bg-surface-alt px-2 py-2">
      <dt className="text-[11px] leading-tight text-muted">{label}</dt>
      <dd className="mt-0.5 text-base font-bold text-ink">{value}</dd>
      <dd className="text-[11px] text-muted opacity-80">({sub})</dd>
    </div>
  );
}
