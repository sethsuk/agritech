"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { alertSubtypeLabel, errorMessage } from "@/lib/i18n/labels";
import { useAlerts, useWorkReport, qk, type AlertRow, type AlertStatusTab } from "@/lib/client/queries";
import { api, errorBody } from "@/lib/client/api";
import { formatDateTime, todayBkk } from "@/lib/time";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { bellWork } from "@/lib/derived/bellWork";
import { BellWorkSection } from "@/components/manager/BellWork";
import { ZonePills } from "@/components/manager/FilterGroups";
import { ALERT_CATEGORY_ICON, ALERT_TIER, chipClass } from "@/lib/ui/badges";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import type { DictKey } from "@/lib/i18n/dictionary";
import { personName } from "@/lib/personName";

const TABS: { value: AlertStatusTab; key: DictKey }[] = [
  { value: "open", key: "statusOpen" },
  { value: "resolved", key: "statusResolved" },
  { value: "dismissed", key: "statusDismissed" },
];

/** "reviewed" (acknowledged, not resolved) is still something to act on → Open tab. */
const tabOf = (a: AlertRow): AlertStatusTab =>
  a.status === "resolved" ? "resolved" : a.status === "dismissed" ? "dismissed" : "open";

export default function AlertsPage() {
  return (
    <Suspense>
      <Alerts />
    </Suspense>
  );
}

/**
 * An identified report's "new report" alert: there is nothing left to do about it, so it can't
 * be reopened (the API refuses too).
 */
const reportIdentified = (a: AlertRow) =>
  a.subtype === "problem_reported" && !!(a.task_logs?.case_id || a.task_logs?.problem_report_reviews);

/**
 * The bell. Its Open tab answers "what needs doing?" (farm, Dec 2026): work that is overdue,
 * work whose last day is today, reports waiting to be identified, then any other alert. The
 * work comes from the daily work report (the dashboard's query, so usually cached).
 *
 * Every alert is loaded once and cached; the Open/Resolved/Dismissed tabs filter in
 * memory, so switching is instant and there's no loading gap. Resolve / Dismiss /
 * Reopen update the cache immediately (optimistic) and offer Undo.
 */
function Alerts() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const alerts = useAlerts();
  const work = useWorkReport(todayBkk(), "day");

  const tab = (TABS.find((t) => t.value === params.get("status"))?.value ?? "open") as AlertStatusTab;
  const urgentOnly = params.get("tier") === "tier_1";
  // Zone side (?zone=AL) — the dashboard's alert tiles carry its zone filter here.
  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;
  const zoneOf = (a: AlertRow) => (a.trees ? zoneKey(a.trees.zone, a.trees.side) : null);

  const setParam = (key: string, value: string | null) => {
    const qs = new URLSearchParams(params);
    if (value) qs.set(key, value); else qs.delete(key);
    replaceQuery(qs);
  };

  const update = useMutation({
    mutationFn: (v: { alertId: string; status: AlertRow["status"]; notes?: string }) =>
      api<{ alert: AlertRow }>("/api/manager/alerts", { method: "PATCH", json: v }),
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: qk.alerts });
      const previous = queryClient.getQueryData<AlertRow[]>(qk.alerts);
      queryClient.setQueryData<AlertRow[]>(qk.alerts, (rows) =>
        rows?.map((a) => (a.alert_id === v.alertId ? { ...a, status: v.status } : a)),
      );
      return { previous };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(qk.alerts, ctx.previous);
      toast.error(errorMessage(errorBody(err), lang));
    },
    onSuccess: ({ alert }) => {
      queryClient.setQueryData<AlertRow[]>(qk.alerts, (rows) =>
        rows?.map((a) => (a.alert_id === alert.alert_id ? alert : a)),
      );
      // Counts elsewhere (dashboard tiles, tree health) depend on open alerts.
      queryClient.invalidateQueries({ queryKey: qk.overview });
      queryClient.invalidateQueries({ queryKey: qk.trees });
    },
  });

  function act(alert: AlertRow, status: AlertRow["status"], notes?: string) {
    const from = alert.status; // exact previous status (incl. "reviewed") for Undo
    update.mutate({ alertId: alert.alert_id, status, notes: notes?.trim() || undefined }, {
      onSuccess: () => {
        const msg = status === "open" ? tr("alertReopenedToast")
          : status === "resolved" ? tr("alertResolvedToast") : tr("alertDismissedToast");
        toast.success(msg, {
          action: { label: tr("undoAction"), onClick: () => update.mutate({ alertId: alert.alert_id, status: from }) },
          duration: 6000,
        });
      },
    });
  }

  const noWork: ReturnType<typeof bellWork> = { overdue: [], today: [] };
  const allWork = work.data ? bellWork(work.data) : noWork;
  // Work has no urgency level, so "urgent only" shows the urgent alerts alone.
  const showWork = tab === "open" && !urgentOnly;
  const todo = work.data ? bellWork(work.data, zone) : noWork;

  // Zones that have work or alerts (plus the one asked for, so its pill shows even with none).
  const zones = [...new Set([...(alerts.data ?? []).map(zoneOf), ...allWork.overdue.concat(allWork.today).map((w) => zoneKey(w.zone, w.side)), zone].filter((z): z is string => !!z))]
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  // An alert with no tree (e.g. a worker-level one) belongs to no zone: shown under "All" only.
  const all = (alerts.data ?? []).filter((a) => !zone || zoneOf(a) === zone);
  // The Open count is what the tab lists: trees with work + open alerts.
  const counts = Object.fromEntries(TABS.map((t) => [t.value, all.filter((a) => tabOf(a) === t.value).length
    + (t.value === "open" ? todo.overdue.length + todo.today.length : 0)]));
  const visible = all
    .filter((a) => tabOf(a) === tab && (!urgentOnly || a.tier === "tier_1"))
    .sort((a, b) =>
      tab === "open"
        ? a.tier.localeCompare(b.tier) || b.created_at.localeCompare(a.created_at)
        : (b.resolution_resolved_at ?? b.created_at).localeCompare(a.resolution_resolved_at ?? a.created_at),
    );
  const loading = alerts.isPending || (showWork && work.isPending);
  const groups: { key: string; title: string | null; rows: AlertRow[] }[] = tab === "open"
    ? [
        { key: "reports", title: `📥 ${tr("bellReportsTitle")}`, rows: visible.filter((a) => a.subtype === "problem_reported") },
        { key: "other", title: `🔔 ${tr("bellOtherTitle")}`, rows: visible.filter((a) => a.subtype !== "problem_reported") },
      ]
    : [{ key: "closed", title: null, rows: visible }];

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">{tr("navAlerts")}</h1>
        <RefreshBar updatedAt={alerts.dataUpdatedAt || undefined} fetching={alerts.isFetching || work.isFetching} onRefresh={() => { alerts.refetch(); work.refetch(); }} />
      </div>

      {/* Zone first (as on the dashboard), so the status tabs sit right above the list. */}
      <div className="mb-4">
        <ZonePills label={tr("zoneLabel")} allLabel={tr("filterZoneAll")} zones={zones} value={zone}
          onChange={(z) => setParam("zone", z)} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setParam("status", t.value === "open" ? null : t.value)}
            className={chipClass(tab === t.value)}
          >
            {tr(t.key)}{alerts.data && (t.value !== "open" || !work.isPending) ? ` (${counts[t.value]})` : ""}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={urgentOnly}
          onClick={() => setParam("tier", urgentOnly ? null : "tier_1")}
          className={chipClass(urgentOnly)}
        >
          {tr("filterUrgentOnly")}
        </button>
      </div>

      {alerts.isError && !alerts.data && <ErrorState error={alerts.error} onRetry={() => alerts.refetch()} />}

      {/* Skeleton only before the first load — never stacked above a stale list. */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />)}
        </div>
      )}

      {showWork && work.isError && !work.data && <div className="mb-6"><ErrorState error={work.error} onRetry={() => work.refetch()} /></div>}
      {showWork && work.data && (
        <>
          <BellWorkSection kind="overdue" trees={todo.overdue} today={work.data.today} />
          <BellWorkSection kind="today" trees={todo.today} today={work.data.today} />
        </>
      )}

      {alerts.data && !loading && !(showWork && work.isError) && visible.length === 0
        && (!showWork || todo.overdue.length + todo.today.length === 0) && (
        <div className="rounded-lg border border-line bg-surface p-10 text-center text-muted">{tr("noAlertsAtAll")}</div>
      )}

      {/* Not before the work above it is in, or the list would jump down under a thumb. */}
      {!loading && groups.filter((g) => g.rows.length > 0).map((g) => (
        <section key={g.key} data-testid={`bell-${g.key}`} className="mb-6">
          {g.title && <h2 className="mb-2 font-semibold text-ink">{g.title} <span className="text-sm font-normal text-muted">· {g.rows.length}</span></h2>}
          <ul className="space-y-3">
            {g.rows.map((alert) => (
              <AlertCard key={alert.alert_id} alert={alert} onAct={(s, notes) => act(alert, s, notes)} />
            ))}
          </ul>
        </section>
      ))}

      {showWork && (
        <Link href={zone ? `/work?zone=${zone}` : "/work"} data-testid="bell-all-work"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline">
          📋 {tr("bellAllWork")} →
        </Link>
      )}
    </div>
  );
}

function AlertCard({ alert, onAct }: { alert: AlertRow; onAct: (s: AlertRow["status"], notes?: string) => void }) {
  const { lang, tr } = useT();
  const tier = ALERT_TIER[alert.tier];
  const tab = tabOf(alert);
  const [confirming, setConfirming] = useState(false);
  // Optional note saved with Resolved / No action needed (what was done, why it's fine).
  const [note, setNote] = useState("");

  return (
    <li data-testid="alert-card" className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 text-2xl">{ALERT_CATEGORY_ICON[alert.category] ?? "📌"}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {tier && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tier.className}`}>{tr(tier.key)}</span>}
            <p className="text-sm font-semibold text-ink">{alertSubtypeLabel(alert.subtype, lang)}</p>
          </div>
          {alert.trees && (
            <p className="mt-0.5 text-xs text-muted">
              <Link href={`/trees/${alert.trees.tree_id}`} className="underline-offset-2 hover:underline">
                {tr("treeTitlePrefix")} {alert.trees.tree_id}
              </Link>
              {" · "}{tr("zoneLabel")} {zoneKey(alert.trees.zone, alert.trees.side)}
            </p>
          )}
          {alert.workers?.users && (
            <p className="text-xs text-muted">{tr("navWorkers")}: {personName(alert.workers.users)}</p>
          )}
          <p className="mt-1 text-xs text-muted">{formatDateTime(alert.created_at, lang)}</p>
          {alert.resolution_notes && <p className="mt-1 text-xs italic text-body">“{alert.resolution_notes}”</p>}
          {alert.subtype?.startsWith("care_") && alert.trees ? (
            // Care-plan alerts (030): confirming PH-08 / restarting a plan happens on the tree page.
            <Link href={`/trees/${alert.trees.tree_id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline sm:min-h-0">
              🌱 {tr("planSectionTitle")} →
            </Link>
          ) : alert.task_logs?.case_id ? (
            <Link href={`/problems/${alert.task_logs.case_id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline sm:min-h-0">
              🩺 {tr("viewProblemLink")} →
            </Link>
          ) : alert.subtype === "problem_reported" && alert.triggered_by_log_id ? (
            // A worker's report (042): the supervisor says what it is.
            <Link href={`/problems/reports/${alert.triggered_by_log_id}`} data-testid="alert-sort-report"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline sm:min-h-0">
              📥 {tr(tab === "open" ? "sortReportLink" : "viewReportLink")} →
            </Link>
          ) : alert.triggered_by_log_id && (
            <Link href={`/logs/${alert.triggered_by_log_id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline sm:min-h-0">
              {tr("viewLogLink")} →
            </Link>
          )}
        </div>
      </div>

      {alert.own ? (
        <p data-testid="alert-own" className="mt-3 rounded-lg bg-surface-alt px-3 py-2 text-xs text-muted">{tr("alertOwnNote")}</p>
      ) : tab === "open" && (
        <label className="mt-3 block">
          <span className="text-xs text-muted">{tr("alertNoteLabel")}</span>
          <input
            type="text"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder={tr("alertNotePlaceholder")}
            className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-primary focus:outline-none"
          />
        </label>
      )}

      {!alert.own && <div className="mt-3 flex flex-wrap justify-end gap-2">
        {tab === "open" ? (
          <>
            <button
              type="button"
              onClick={() => onAct("resolved", note)}
              className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white active:bg-primary-press"
            >
              {tr("statusResolved")}
            </button>
            {confirming ? (
              <button
                type="button"
                onClick={() => { setConfirming(false); onAct("dismissed", note); }}
                className="inline-flex min-h-11 items-center rounded-lg border border-warning bg-warning-tint px-4 text-sm font-semibold text-warning-ink"
              >
                {tr("confirmAction")}: {tr("dismissAction")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface-alt px-4 text-sm font-semibold text-body active:bg-surface-press"
              >
                {tr("dismissAction")}
              </button>
            )}
          </>
        ) : !reportIdentified(alert) && (
          <button
            type="button"
            onClick={() => onAct("open")}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-body active:bg-surface-alt"
          >
            ↺ {tr("reopenAction")}
          </button>
        )}
      </div>}
    </li>
  );
}
