"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { useProblemReports, useProblems } from "@/lib/client/queries";
import { ZonePills } from "@/components/manager/FilterGroups";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { CaseStatusBadge } from "@/components/manager/CaseStatusBadge";
import { chipClass } from "@/lib/ui/badges";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { formatDate, formatDateTime } from "@/lib/time";
import { isNewToday } from "@/lib/derived/newProblems";
import { NewReportsSection } from "@/components/manager/NewReports";
import type { ProblemCaseListRow, ProblemGroup } from "@/types/database";

type Show = "live" | "new" | "ready" | "overdue" | "closed";
const SHOWS: Show[] = ["live", "new", "ready", "overdue", "closed"];
const GROUPS: ProblemGroup[] = ["disease", "pest", "soil_nutrient", "other"];

export default function ProblemsPage() {
  return (
    <Suspense>
      <Problems />
    </Suspense>
  );
}

/**
 * Every live problem case (plus recent closed ones) is loaded once; status, zone, group
 * and severity filters run in memory and live in the URL. Waiting-to-close and overdue
 * cases are what the crew lead acts on, so they sort first.
 */
function Problems() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const problems = useProblems();
  const reports = useProblemReports();

  const show: Show = (SHOWS as string[]).includes(params.get("show") ?? "") ? (params.get("show") as Show) : "live";
  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;
  const group = (GROUPS as string[]).includes(params.get("group") ?? "") ? (params.get("group") as ProblemGroup) : null;
  const severe = params.get("severe") === "1";
  // A supervisor's zone sides, from the Staff page's progress numbers (`zones=AL,AR`).
  const zoneSet = params.get("zones")?.split(",").filter((z) => parseZoneKey(z)) ?? null;

  const setParam = (key: string, value: string | null) => {
    const qs = new URLSearchParams(params);
    if (value) qs.set(key, value); else qs.delete(key);
    replaceQuery(qs);
  };

  const all = useMemo(() => problems.data ?? [], [problems.data]);
  const zones = useMemo(() => [...new Set(all.map((c) => zoneKey(c.zone, c.side)))].sort(), [all]);
  const filtered = useMemo(() => all
    .filter((c) => {
      if (show === "closed") return c.status === "closed";
      if (c.status === "closed") return false;
      if (show === "new") return isNewToday(c);
      if (show === "ready") return c.status === "ready_to_close";
      if (show === "overdue") return c.status === "open" && c.overdue_count > 0;
      return true;
    })
    .filter((c) => !zone || zoneKey(c.zone, c.side) === zone)
    .filter((c) => !group || c.problem_group === group)
    .filter((c) => !severe || (c.severity ?? 0) >= 3)
    .filter((c) => !zoneSet || zoneSet.includes(zoneKey(c.zone, c.side)))
    .sort((a, b) => show === "closed" ? 0 : show === "new" ? b.opened_at.localeCompare(a.opened_at) : rank(a) - rank(b) || (a.oldest_overdue ?? "9").localeCompare(b.oldest_overdue ?? "9")),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [all, show, zone, group, severe, params.get("zones")]);

  const count = (s: Show) => all.filter((c) =>
    s === "closed" ? c.status === "closed"
      : s === "new" ? isNewToday(c)
      : s === "ready" ? c.status === "ready_to_close"
      : s === "overdue" ? c.status === "open" && c.overdue_count > 0
      : c.status !== "closed").length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-ink">🩺 {tr("navProblems")}</h1>
          {/* Phones have no Map tab: this is their way there. */}
          <Link href="/map" className="flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-primary-ink active:bg-surface-alt" data-testid="problems-map-link">
            🗺️ {tr("mapLink")}
          </Link>
        </div>
        <RefreshBar updatedAt={problems.dataUpdatedAt || undefined} fetching={problems.isFetching} onRefresh={() => problems.refetch()} />
      </div>

      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {SHOWS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={show === s} onClick={() => setParam("show", s === "live" ? null : s)} className={chipClass(show === s)}>
              {tr(`problemsShow_${s}`)} ({problems.data ? count(s) : "…"})
            </button>
          ))}
          <InfoTip text={tr("help_problemsList")} />
        </div>
        <ZonePills label={tr("zoneLabel")} allLabel={tr("filterZoneAll")} zones={zones} value={zone} onChange={(z) => setParam("zone", z)} />
        <div className="flex flex-wrap gap-2">
          {GROUPS.map((g) => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => setParam("group", group === g ? null : g)} className={chipClass(group === g)}>
              {tr(`problemGroup_${g}`)}
            </button>
          ))}
          <button type="button" aria-pressed={severe} onClick={() => setParam("severe", severe ? null : "1")} className={chipClass(severe)}>
            {tr("filterSevere")}
          </button>
        </div>
        {zoneSet && (
          <button type="button" onClick={() => setParam("zones", null)} className={chipClass(true)} data-testid="problems-zones-filter">
            📍 {zoneSet.join(", ")} ✕
          </button>
        )}
      </div>

      <NewReportsSection reports={reports} zones={zoneSet ?? (zone ? [zone] : null)} />

      {problems.isError && !problems.data && <ErrorState error={problems.error} onRetry={() => problems.refetch()} />}
      {problems.isPending && <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-surface-alt" />)}</div>}
      {problems.data && filtered.length === 0 && (
        <div className="rounded-lg border border-line bg-surface p-8 text-center text-muted">{tr("noProblemsFound")}</div>
      )}

      <ul className="space-y-2">
        {filtered.map((c) => (
          <li key={c.case_id}>
            <Link href={`/problems/${c.case_id}`} className="flex min-h-15 items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 active:bg-surface-alt" data-testid="problem-row">
              <span aria-hidden className="text-2xl">{c.icon}</span>
              {/* The badge drops under the name when both don't fit (Burmese dates on a phone). */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="min-w-[6.5rem] flex-1">
                  <p className="truncate font-semibold text-ink" data-testid="problem-row-name">
                    {c.tree_id} · {t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {isNewToday(c) && <span className="font-semibold text-status-ink">🆕 </span>}
                    {zoneKey(c.zone, c.side)} · {tr("problemOpenedOn", { date: isNewToday(c) ? formatDateTime(c.opened_at, lang) : formatDate(c.opened_at, lang) })}
                    {c.reported_by_name ? ` · ${c.reported_by_name}` : ""}
                    {(c.report_count ?? 1) > 1 && <span className="font-semibold text-status-ink"> · 👥 {tr("reportedByCount", { n: c.report_count! })}</span>}
                  </p>
                </div>
                <div className="ml-auto flex flex-shrink-0 flex-col items-end gap-1">
                  <CaseStatusBadge row={c} />
                  {c.severity && <span className="text-xs font-semibold text-warning-ink">{tr("severityLevel", { n: c.severity })}</span>}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ready to close → overdue → the rest. */
function rank(c: ProblemCaseListRow): number {
  if (c.status === "ready_to_close") return 0;
  if (c.overdue_count > 0) return 1;
  return 2;
}
