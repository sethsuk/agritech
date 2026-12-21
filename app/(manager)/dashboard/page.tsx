"use client";

import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { useT } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { alertSubtypeLabel, colorName, COLOR_ICON, flagLabel, taskLabel } from "@/lib/i18n/labels";
import { useOverview, usePlans, useTaskDefs, useWorkReport, type Overview } from "@/lib/client/queries";
import { summarizeWork } from "@/lib/derived/workSummary";
import { unassignedCount, unassignedOverdue, workersBehind } from "@/lib/derived/problemOwners";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { daysBetween, daysSince, formatDate, formatDateTime, RANGE_KEYS, todayBkk, type RangeKey } from "@/lib/time";
import { ALERT_CATEGORY_ICON, ALERT_TIER, validationBadgeClass } from "@/lib/ui/badges";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { PeriodBar, ZonePills } from "@/components/manager/FilterGroups";
import { useStaffViewer } from "@/components/manager/StaffContext";
import type { DictKey } from "@/lib/i18n/dictionary";

const RANGE_LABEL: Record<RangeKey, DictKey> = {
  today: "rangeToday", week: "rangeWeek", month: "rangeMonth", year: "rangeYear", all: "rangeAll",
};
const GRADE_ORDER = ["A", "B", "C", "reject"];

export default function DashboardPage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}

/**
 * Manager overview. The whole snapshot is fetched ONCE (one DB round trip) and cached;
 * zone and range filters are pure client-side selection over pre-grouped numbers, so
 * switching them is instant. Filters live in the URL so Back returns to the same view.
 */
function Dashboard() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const overview = useOverview();
  const taskDefs = useTaskDefs();
  // Care plans (030): what's waiting for the supervisor — shown once any tree is on a plan.
  const plans = usePlans();

  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;
  const range: RangeKey = (RANGE_KEYS as string[]).includes(params.get("range") ?? "")
    ? (params.get("range") as RangeKey)
    : "week";

  const setFilter = (next: { zone?: string | null; range?: RangeKey }) => {
    const qs = new URLSearchParams(params);
    if (next.zone) qs.set("zone", next.zone);
    else if (next.zone === null) qs.delete("zone");
    if (next.range) qs.set("range", next.range);
    replaceQuery(qs);
  };

  const view = useMemo(() => (overview.data ? select(overview.data, zone, range) : null), [overview.data, zone, range]);

  // Query string the tiles carry to the Logs page, so it opens on the same slice.
  const sliceQs = new URLSearchParams({ range, ...(zone ? { zone } : {}) }).toString();
  // …and the Alerts page, on the same zone (alerts have no period).
  const alertsHref = (tier?: "tier_1") =>
    `/alerts${tier || zone ? `?${new URLSearchParams({ ...(tier ? { tier } : {}), ...(zone ? { zone } : {}) })}` : ""}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">{tr("dashboardTitle")}</h1>
        <RefreshBar
          updatedAt={overview.dataUpdatedAt || undefined}
          fetching={overview.isFetching}
          onRefresh={() => overview.refetch()}
        />
      </div>
      <ScopeNote />

      {/* Daily work report: the owner's "did every zone get its work done?" — one tap from here
          on a phone (the bottom bar has no room for it). */}
      <Link href="/work" data-testid="dashboard-work-link"
        className="mb-4 flex min-h-15 items-center gap-3 rounded-lg border-2 border-primary bg-surface px-4 py-3 active:bg-primary-tint">
        <span aria-hidden className="text-2xl">📋</span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-primary-ink">{tr("navWork")}</span>
          <TodayWorkLine />
        </span>
        <span aria-hidden className="text-lg text-primary-ink">›</span>
      </Link>

      {/* Filters */}
      <div className="mb-6 space-y-3">
        <PeriodBar
          label={tr("filterRange")}
          options={RANGE_KEYS.map((r) => ({ value: r, label: tr(RANGE_LABEL[r]) }))}
          value={range}
          onChange={(r) => setFilter({ range: r })}
        />
        <ZonePills
          label={tr("zoneLabel")}
          allLabel={tr("filterZoneAll")}
          zones={(overview.data?.zones ?? []).map((z) => zoneKey(z.zone, z.side))}
          value={zone}
          onChange={(z) => setFilter({ zone: z })}
        />
      </div>

      {overview.isError && !overview.data && (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
      )}

      {/* Stat tiles */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {!view
          ? !overview.isError && Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />
            ))
          : [
              { label: tr("statOpenAlerts"), help: tr("help_openAlerts"), value: view.openAlerts, color: "text-caution-ink", href: alertsHref() },
              { label: tr("statUrgentAlerts"), help: tr("help_urgentAlerts"), value: view.urgentAlerts, color: "text-warning-ink", href: alertsHref("tier_1") },
              { label: tr("statLogsLabel"), help: tr("help_logs"), value: view.logs, color: "text-primary-ink", href: `/logs?${sliceQs}`,
                // Whole-zone sprays and watering aren't tree records — the farm read this
                // tile as "the spray wasn't saved" (Dec 2026).
                note: tr("statLogsZoneNote") },
              { label: tr("statFruitHarvested"), help: tr("help_fruit"), value: view.fruitTotal, color: "text-status-ink", href: `/logs?${sliceQs}&task=harvest` },
              {
                label: tr("statStaleTrees", { n: overview.data!.staleDays }),
                help: tr("help_staleTrees", { n: overview.data!.staleDays }),
                value: view.staleCount, color: "text-caution-ink",
                href: `/trees?stale=1${zone ? `&zone=${zone}` : ""}`,
              },
              { label: tr("statOverdueSets"), help: tr("help_overdueSets"), value: view.overdueSets.length, color: "text-warning-ink", href: "#overdue-sets" },
            ].map(({ label, help, value, color, href, note }: { label: string; help: string; value: number; color: string; href: string; note?: string }) => (
              <div key={label} className="relative rounded-lg border border-line bg-surface">
                <Link href={href} className="block h-full rounded-lg p-4 pr-10 active:bg-surface-alt">
                  <p className="text-xs leading-snug text-muted">{label}</p>
                  <p className={`mt-1 text-3xl font-bold ${color}`}>{value}</p>
                  {note && <p className="mt-1 text-xs leading-snug text-muted" data-testid="stat-logs-note">{note}</p>}
                </Link>
                <span className="absolute right-2 top-2">
                  <InfoTip text={help} label={label} />
                </span>
              </div>
            ))}
      </div>

      {/* Problems (crew lead's work): not period-filtered — these are live states. */}
      {view && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="problem-tiles">
          {[
            { label: tr("statNewProblems"), help: tr("help_newProblems"), value: view.problemsNew, color: "text-status-ink", href: `/problems?show=new${zone ? `&zone=${zone}` : ""}` },
            { label: tr("statOpenProblems"), help: tr("help_openProblems"), value: view.problemsOpen, color: "text-caution-ink", href: `/problems${zone ? `?zone=${zone}` : ""}` },
            { label: tr("statReadyToClose"), help: tr("help_readyToClose"), value: view.problemsReady, color: "text-primary-ink", href: `/problems?show=ready${zone ? `&zone=${zone}` : ""}` },
            { label: tr("statOverdueProblems"), help: tr("help_overdueProblems"), value: view.problemsOverdue, color: "text-warning-ink", href: `/problems?show=overdue${zone ? `&zone=${zone}` : ""}` },
            // Problems nobody has (owner, Dec 2026): they get neglected, so they're a tile of their own.
            { label: tr("statUnassignedProblems"), help: tr("help_unassignedProblems"), value: view.problemsUnassigned, color: "text-warning-ink", href: `/problems?show=unassigned${zone ? `&zone=${zone}` : ""}`, testId: "tile-unassigned" },
          ].map(({ label, help, value, color, href, testId }) => (
            <div key={label} className="relative rounded-lg border border-line bg-surface" data-testid={testId}>
              <Link href={href} className="block h-full rounded-lg p-4 pr-10 active:bg-surface-alt">
                <p className="text-xs leading-snug text-muted">🩺 {label}</p>
                <p className={`mt-1 text-3xl font-bold ${color}`}>{value}</p>
              </Link>
              <span className="absolute right-2 top-2"><InfoTip text={help} label={label} /></span>
            </div>
          ))}
        </div>
      )}

      {view && view.treesToCheck > 0 && (
        // The bloom → harvest guide's nudges (041) — the same list as "Go and check" on /today.
        <Link href="/today" data-testid="tile-trees-to-check"
          className="mb-6 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line bg-surface p-4 active:bg-surface-alt">
          <span className="text-sm text-body">🌸 {tr("goCheckTreesTile")}</span>
          <span className="text-2xl font-bold text-caution-ink">{view.treesToCheck} ›</span>
        </Link>
      )}

      {(() => {
        const open = (plans.data ?? []).filter((p) => !zone || zoneKey(p.zone, p.side) === zone);
        if (!plans.data || plans.data.length === 0) return null;
        const q = zone ? `&zone=${zone}` : "";
        return (
          <div className="mb-6 grid grid-cols-3 gap-3" data-testid="plan-tiles">
            {[
              { label: tr("plansShowAwaiting"), value: open.filter((p) => p.awaiting_count > 0).length, color: "text-status-ink", href: `/plans?show=awaiting${q}` },
              { label: tr("plansShowOverdue"), value: open.filter((p) => p.overdue_count > 0).length, color: "text-warning-ink", href: `/plans?show=overdue${q}` },
              { label: tr("plansDueApproval"), value: open.filter((p) => p.day_n >= p.length_days).length, color: "text-caution-ink", href: `/plans?show=approval${q}` },
            ].map(({ label, value, color, href }) => (
              <Link key={label} href={href} className="block rounded-lg border border-line bg-surface p-4 active:bg-surface-alt">
                <p className="text-xs leading-snug text-muted">🌱 {label}</p>
                <p className={`mt-1 text-3xl font-bold ${color}`}>{value}</p>
              </Link>
            ))}
          </div>
        );
      })()}

      {view && view.fruitTotal > 0 && (
        <div className="mb-8 flex flex-wrap gap-2" aria-label={tr("gradeSummaryTitle")}>
          {view.fruitByGrade.map(([grade, count]) => (
            <span key={grade} className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-body">
              {grade === "reject" ? tr("gradeLabelReject") : grade}: {count} {tr("fruitCountUnit")}
            </span>
          ))}
        </div>
      )}

      {view && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title={tr("staleTreesTitle", { n: overview.data!.staleDays })} empty={tr("noStaleTrees")} count={view.staleTrees.length}>
            {view.staleTrees.map((tree) => {
              const days = daysSince(tree.last_log_at);
              return (
                <Row key={tree.tree_id} href={`/trees/${tree.tree_id}`} title={tree.tree_id} subtitle={zoneKey(tree.zone, tree.side)}>
                  <span className="rounded-full bg-caution-tint px-2 py-0.5 text-xs font-semibold text-caution-ink">
                    {days !== null ? `${days} ${tr("daysAgoSuffix")}` : tr("neverLoggedYet")}
                  </span>
                </Row>
              );
            })}
          </Section>

          <Section
            title={tr("overdueProblemsTitle")}
            empty={tr("noOverdueProblems")}
            count={view.overdueProblems.length}
            action={<Link href="/problems?show=overdue" className="inline-flex min-h-11 items-center text-sm text-primary-ink hover:underline sm:min-h-0">{tr("viewAll")} →</Link>}
          >
            {view.overdueProblems.slice(0, 10).map((p) => (
              <Row
                key={p.case_id}
                href={`/problems/${p.case_id}`}
                icon={p.icon}
                title={`${p.tree_id} · ${t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang)}`}
                subtitle={`${zoneKey(p.zone, p.side)}${p.severity ? ` · ${tr("severityLevel", { n: p.severity })}` : ""} · ${p.worker_name ? `👤 ${p.worker_name}` : `⚠️ ${tr("statUnassignedProblems")}`}`}
              >
                <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                  {tr("todoOverdue", { n: daysBetween(p.oldest_overdue, todayBkk()) })}
                </span>
              </Row>
            ))}
          </Section>

          {/* Who is behind on the problems they were given (owner, Dec 2026). */}
          <Section
            id="workers-behind"
            title={tr("workersBehindTitle")}
            empty={tr("noWorkersBehind")}
            count={view.workersBehind.length + (view.unassignedOverdue > 0 ? 1 : 0)}
          >
            {view.workersBehind.map((w) => (
              <Row key={w.workerId} href={`/problems?show=overdue&worker=${w.workerId}${zone ? `&zone=${zone}` : ""}`} icon="👤" title={w.name}>
                <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                  {tr("overdueProblemsCount", { n: w.overdue })}
                </span>
              </Row>
            ))}
            {view.unassignedOverdue > 0 && (
              <Row href={`/problems?show=overdue&worker=none${zone ? `&zone=${zone}` : ""}`} icon="⚠️" title={tr("statUnassignedProblems")}>
                <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                  {tr("overdueProblemsCount", { n: view.unassignedOverdue })}
                </span>
              </Row>
            )}
          </Section>

          <Section id="overdue-sets" title={tr("overdueSetsTitle")} empty={tr("noOverdueSets")} count={view.overdueSets.length}>
            {view.overdueSets.map((set) => (
              <Row
                key={set.set_id}
                href={`/trees/${set.tree_id}`}
                title={`${set.tree_id} · ${COLOR_ICON[set.color] ?? ""} ${colorName(set.color, lang)}`}
                subtitle={`${tr("setRemaining", { n: Math.max(set.remaining, 0) })} · ${formatDate(set.harvest_window_end, lang)}`}
              >
                <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                  {daysSince(`${set.harvest_window_end}T23:59:59+07:00`) ?? 0} {tr("overdueByDaysSuffix")}
                </span>
              </Row>
            ))}
          </Section>

          <Section
            title={tr("recentAlertsTitle")}
            empty={tr("noOpenAlerts")}
            count={view.recentAlerts.length}
            action={<Link href={alertsHref()} className="inline-flex min-h-11 items-center text-sm text-primary-ink hover:underline sm:min-h-0">{tr("viewAll")} →</Link>}
          >
            {view.recentAlerts.map((alert) => {
              const tier = ALERT_TIER[alert.tier];
              return (
                <Row
                  key={alert.alert_id}
                  href={alertsHref()}
                  icon={ALERT_CATEGORY_ICON[alert.category] ?? "📌"}
                  title={`${alertSubtypeLabel(alert.subtype, lang)}${alert.tree_id ? ` · ${alert.tree_id}` : ""}`}
                  subtitle={formatDateTime(alert.created_at, lang)}
                >
                  {tier && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tier.className}`}>{tr(tier.key)}</span>}
                </Row>
              );
            })}
          </Section>

          <Section
            title={tr("recentLogsTitle")}
            empty={tr("noLogsYet")}
            count={view.recentLogs.length}
            action={<Link href={`/logs?${sliceQs}`} className="inline-flex min-h-11 items-center text-sm text-primary-ink hover:underline sm:min-h-0">{tr("viewAll")} →</Link>}
          >
            {view.recentLogs.map((log) => (
              <Row
                key={log.log_id}
                href={`/logs/${log.log_id}`}
                title={`${log.tree_id} · ${taskLabel(log.task_def_id, taskDefs.data, lang)}`}
                subtitle={`${formatDateTime(log.submitted_at, lang)}${log.worker_name ? ` · ${log.worker_name}` : ""}`}
              >
                {log.validation_status === "flagged" && (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${validationBadgeClass("flagged")}`}>
                    {log.validation_flags[0] ? flagLabel(log.validation_flags[0], lang) : tr("validationFlagged")}
                  </span>
                )}
              </Row>
            ))}
          </Section>
        </div>
      )}
    </div>
  );
}

/** Narrow the pre-grouped snapshot to one zone (or all) and one range. Pure. */
function select(o: Overview, zone: string | null, range: RangeKey) {
  const z = parseZoneKey(zone);
  const inZone = (r: { zone: string | null; side: string | null }) => !z || (r.zone === z.zone && r.side === z.side);

  const logs = o.logCounts.filter(inZone).reduce((n, r) => n + Number(r[range]), 0);

  const grades = new Map<string, number>();
  for (const f of o.fruit.filter(inZone)) grades.set(f.grade, (grades.get(f.grade) ?? 0) + Number(f[range]));
  const fruitByGrade = [...grades.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => GRADE_ORDER.indexOf(a[0]) - GRADE_ORDER.indexOf(b[0]));

  const alerts = o.alerts.filter((a) => !z || inZone(a));
  const problems = (o.problems ?? []).filter(inZone);
  // Compare as instants, not strings: Postgres and JS serialise timestamps differently.
  const since = range === "all" ? null : Date.parse(o.bounds[range]);

  return {
    logs,
    fruitByGrade,
    fruitTotal: fruitByGrade.reduce((n, [, c]) => n + c, 0),
    openAlerts: alerts.length,
    urgentAlerts: alerts.filter((a) => a.tier === "tier_1").length,
    recentAlerts: alerts.slice(0, 10),
    staleCount: o.staleCounts.filter(inZone).reduce((n, r) => n + Number(r.count), 0),
    staleTrees: o.staleTrees.filter(inZone).slice(0, 20),
    overdueSets: o.overdueSets.filter(inZone),
    problemsOpen: problems.reduce((n, p) => n + p.open + p.ready, 0),
    problemsReady: problems.reduce((n, p) => n + p.ready, 0),
    problemsNew: (o.newProblems ?? []).filter(inZone).length,
    treesToCheck: (o.treesToCheck ?? []).filter(inZone).length,
    problemsOverdue: problems.reduce((n, p) => n + p.overdue, 0),
    problemsUnassigned: unassignedCount(problems),
    workersBehind: workersBehind(problems),
    unassignedOverdue: unassignedOverdue(problems),
    overdueProblems: (o.overdueProblems ?? []).filter(inZone),
    recentLogs: o.recentLogs
      .filter(inZone)
      .filter((l) => since === null || Date.parse(l.submitted_at) >= since)
      .slice(0, 20),
  };
}

function Section({
  id, title, empty, count, action, children,
}: { id?: string; title: string; empty: string; count: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-ink">{title}</h2>
        {action}
      </div>
      <div className="space-y-2">
        {count === 0 ? (
          <div className="rounded-lg border border-line bg-surface p-6 text-center text-sm text-muted">{empty}</div>
        ) : children}
      </div>
    </section>
  );
}

function Row({
  href, title, subtitle, icon, children,
}: { href: string; title: string; subtitle?: string; icon?: string; children?: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-14 items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 active:bg-surface-alt">
      {icon && <span aria-hidden className="text-xl">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{title}</p>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {children}
    </Link>
  );
}

/**
 * Today's work in one line under the dashboard's "Daily work" link: done, outstanding, overdue,
 * zones not watered (farm request, Dec 2026). Same query as /work's default view, so opening
 * the report is instant. Until it loads, the link's plain description.
 */
function TodayWorkLine() {
  const { tr } = useT();
  const work = useWorkReport(todayBkk(), "day");
  if (!work.data) return <span className="block text-sm text-muted">{tr("workDashLink")}</span>;
  const s = summarizeWork(work.data);
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-3 text-sm" data-testid="dashboard-work-today">
      <span className="font-semibold text-primary-ink">✓ {tr("workSummaryDone", { n: s.done })}</span>
      <span className={s.pending > 0 ? "font-semibold text-caution-ink" : "text-muted"}>⏳ {tr("workSummaryPending", { n: s.pending })}</span>
      {s.overdue > 0 && <span className="font-semibold text-warning-ink">⏰ {tr("workOverdueCount", { n: s.overdue })}</span>}
      {s.notWateredZones.length > 0 && (
        <span className="font-semibold text-warning-ink">💧 {tr("workSummaryNotWateredShort", { n: s.notWateredZones.length })}</span>
      )}
    </span>
  );
}

/** A supervisor sees only their zones (owner, Dec 2026) — say which, so a short list isn't a surprise. */
function ScopeNote() {
  const { tr } = useT();
  const scope = useStaffViewer()?.scope;
  if (!scope) return null;
  return (
    <p data-testid="scope-note" className={`-mt-2 mb-4 text-sm font-semibold ${scope.length ? "text-body" : "text-warning-ink"}`}>
      {scope.length ? tr("yourZonesNote", { zones: scope.join(" · ") }) : `⚠️ ${tr("noZonesYetNote")}`}
    </p>
  );
}
