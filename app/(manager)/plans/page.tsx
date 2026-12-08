"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { usePlans, useTrees } from "@/lib/client/queries";
import { ZonePills } from "@/components/manager/FilterGroups";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { StartPlanForm } from "@/components/manager/StartPlanForm";
import { chipClass } from "@/lib/ui/badges";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { formatDate } from "@/lib/time";
import type { CarePlanState } from "@/types/database";

type Show = "all" | "awaiting" | "overdue" | "approval";
const SHOWS: Show[] = ["all", "awaiting", "overdue", "approval"];

export default function PlansPage() {
  return (
    <Suspense>
      <Plans />
    </Suspense>
  );
}

/** A plan whose day-120 check (its last day) has come. */
const dueForApproval = (p: CarePlanState) => p.day_n >= p.length_days;

/**
 * Every tree on an open care plan (030), loaded once; zone and show filters run in memory
 * and live in the URL. Overdue and due-for-approval trees sort first. Below: start the
 * post-harvest plan for a whole zone (for trees picked without a harvest log).
 */
function Plans() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const plans = usePlans();
  const trees = useTrees();

  const show: Show = (SHOWS as string[]).includes(params.get("show") ?? "") ? (params.get("show") as Show) : "all";
  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;
  const setParam = (key: string, value: string | null) => {
    const qs = new URLSearchParams(params);
    if (value) qs.set(key, value); else qs.delete(key);
    replaceQuery(qs);
  };

  const all = useMemo(() => plans.data ?? [], [plans.data]);
  const zones = useMemo(() => [...new Set(all.map((p) => zoneKey(p.zone, p.side)))].sort(), [all]);
  // Active trees per zone side, for the start-a-zone picker and its confirmation.
  const allZones = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tree of trees.data ?? []) {
      if (tree.status !== "active") continue;
      const k = zoneKey(tree.zone, tree.side);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return counts;
  }, [trees.data]);
  const match = (p: CarePlanState, s: Show) =>
    s === "all" || (s === "awaiting" ? p.awaiting_count > 0 : s === "overdue" ? p.overdue_count > 0 : dueForApproval(p));
  const filtered = useMemo(() => all
    .filter((p) => match(p, show))
    .filter((p) => !zone || zoneKey(p.zone, p.side) === zone)
    .sort((a, b) => b.awaiting_count - a.awaiting_count || Number(dueForApproval(b)) - Number(dueForApproval(a)) || b.overdue_count - a.overdue_count
      || a.day0.localeCompare(b.day0) || a.tree_id.localeCompare(b.tree_id)),
  [all, show, zone]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-ink">🌱 {tr("plansTitle")}</h1>
        <RefreshBar updatedAt={plans.dataUpdatedAt || undefined} fetching={plans.isFetching} onRefresh={() => plans.refetch()} />
      </div>

      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {SHOWS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={show === s} onClick={() => setParam("show", s === "all" ? null : s)} className={chipClass(show === s)}>
              {s === "all" ? tr("plansCount", { n: plans.data ? all.length : 0 })
                : s === "awaiting" ? `${tr("plansShowAwaiting")} (${all.filter((p) => match(p, s)).length})`
                : s === "overdue" ? `${tr("plansShowOverdue")} (${all.filter((p) => match(p, s)).length})`
                : `${tr("plansDueApproval")} (${all.filter((p) => match(p, s)).length})`}
            </button>
          ))}
        </div>
        <ZonePills label={tr("zoneLabel")} allLabel={tr("filterZoneAll")} zones={zones} value={zone} onChange={(z) => setParam("zone", z)} />
      </div>

      {plans.isError && !plans.data && <ErrorState error={plans.error} onRetry={() => plans.refetch()} />}
      {plans.isPending && <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-alt" />)}</div>}
      {plans.data && filtered.length === 0 && (
        <div className="rounded-lg border border-line bg-surface p-8 text-center text-muted">{tr("plansEmpty")}</div>
      )}

      <ul className="space-y-2">
        {filtered.map((p) => (
          <li key={p.plan_id}>
            <Link href={`/trees/${p.tree_id}`} data-testid="plan-row"
              className="flex min-h-15 items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 active:bg-surface-alt">
              <span aria-hidden className="text-2xl">{p.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-ink">
                  {p.tree_id} · {tr("planDayN", { n: Math.max(p.day_n, 0), total: p.length_days })}
                </p>
                <p className="truncate text-xs text-muted">
                  {zoneKey(p.zone, p.side)} · {t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang)} · {tr("planDay0", { date: formatDate(p.day0, lang) })}
                </p>
              </div>
              <div className="flex flex-shrink-0 flex-col items-end gap-1 text-xs">
                <span className="font-semibold text-body">{p.health_group ? tr("planGroup", { g: p.health_group }) : tr("planNoGroupYet")}</span>
                <span className="text-muted">{p.steps_done}/{p.steps_total}</span>
                {p.awaiting_count > 0 && <span className="font-semibold text-status-ink">⏳ {tr("plansShowAwaiting")}</span>}
                {p.overdue_count > 0 && <span className="font-semibold text-warning-ink">{tr("planOverdueCount", { n: p.overdue_count })}</span>}
                {dueForApproval(p) && <span className="font-semibold text-caution-ink">{tr("plansDueApproval")}</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-8 max-w-md rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-3 text-sm font-semibold text-body">{tr("planStartTitle")}</h2>
        <StartPlanForm zones={allZones} />
      </div>
    </div>
  );
}
