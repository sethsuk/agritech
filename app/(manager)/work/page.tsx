"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery } from "@/lib/client/replaceQuery";
import { useT } from "@/lib/i18n/LanguageContext";
import { t, type Lang } from "@/lib/i18n/t";
import { taskLabel } from "@/lib/i18n/labels";
import { useTaskDefs, useWorkReport, type WorkReport } from "@/lib/client/queries";
import { parseZoneKey, zoneKey } from "@/lib/treeId";
import { addDays, formatDate, formatDateTime, formatTime, formatWeekdayDay, todayBkk } from "@/lib/time";
import { sprayKindIcon } from "@/lib/zoneSprayKinds";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { PeriodBar, ZonePills } from "@/components/manager/FilterGroups";
import { WorkSummaryCard } from "@/components/manager/WorkSummaryCard";
import { summarizeWork } from "@/lib/derived/workSummary";
import type { DictKey } from "@/lib/i18n/dictionary";

type Span = "day" | "week";
type Tr = (key: DictKey, vars?: Record<string, string | number>) => string;

/** How many rows a list shows before "show all". */
const LIST_PREVIEW = 5;

export default function WorkPage() {
  return (
    <Suspense>
      <Work />
    </Suspense>
  );
}

/**
 * Daily work report (farm request, Dec 2026): for a day or a Monday–Sunday week, one card per
 * zone side — watering, zone sprays, tree records by task — and what is still outstanding
 * now (problem to-dos, care-plan steps). Every row opens its detail (the record, the case,
 * the tree). Day, span and zone live in the URL, so Back and shared links keep the view.
 */
function Work() {
  const { lang, tr } = useT();
  const params = useSearchParams();
  const today = todayBkk();
  const askedDate = params.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(askedDate) && askedDate <= today ? askedDate : today;
  const span: Span = params.get("span") === "week" ? "week" : "day";
  const zone = parseZoneKey(params.get("zone")) ? params.get("zone")! : null;
  const report = useWorkReport(date, span);
  const taskDefs = useTaskDefs();

  const set = (next: { date?: string; span?: Span; zone?: string | null }) => {
    const qs = new URLSearchParams(params);
    const put = (k: string, v: string | null | undefined, dflt: string | null) => {
      if (v === undefined) return;
      if (v === null || v === dflt) qs.delete(k); else qs.set(k, v);
    };
    put("date", next.date, today);
    put("span", next.span, "day");
    put("zone", next.zone, null);
    replaceQuery(qs);
  };

  const step = span === "week" ? 7 : 1;
  const nextDate = addDays(date, step);
  const data = report.data;
  const zones = (data?.zones ?? []).filter((z) => !zone || zoneKey(z.zone, z.side) === zone);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">📋 {tr("navWork")}</h1>
        <RefreshBar updatedAt={report.dataUpdatedAt || undefined} fetching={report.isFetching} onRefresh={() => report.refetch()} />
      </div>
      <p className="mb-4 text-sm text-muted">
        {tr("workIntro")}{" "}
        {/* Logs left the phone bar for Bloom (owner, Dec 2026): every record is one tap from here. */}
        <Link href="/logs" data-testid="work-all-records" className="font-semibold text-primary-ink hover:underline">{tr("workAllRecords")} →</Link>
      </p>

      <div className="mb-4 space-y-3">
        <PeriodBar
          label={tr("filterRange")}
          options={[{ value: "day" as Span, label: tr("workSpanDay") }, { value: "week" as Span, label: tr("workSpanWeek") }]}
          value={span}
          onChange={(s) => set({ span: s })}
        />
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => set({ date: addDays(date, -step) })}
            aria-label={tr(span === "week" ? "workPrevWeek" : "workPrevDay")}
            className="h-11 w-11 flex-shrink-0 rounded-lg border border-line bg-surface text-lg font-bold text-body active:bg-surface-alt">◀</button>
          <p className="min-w-0 flex-1 text-center text-base font-semibold text-ink" data-testid="work-period">
            {data && data.span === span
              ? span === "week" ? `${formatDate(data.from, lang)} – ${formatDate(data.to, lang)}` : formatDate(data.date, lang)
              : formatDate(date, lang)}
            {date === today && span === "day" && <span className="ml-2 text-sm font-normal text-muted">({tr("rangeToday")})</span>}
          </p>
          <button type="button" onClick={() => set({ date: nextDate > today ? today : nextDate })} disabled={date >= today}
            aria-label={tr(span === "week" ? "workNextWeek" : "workNextDay")}
            className="h-11 w-11 flex-shrink-0 rounded-lg border border-line bg-surface text-lg font-bold text-body active:bg-surface-alt disabled:opacity-40">▶</button>
        </div>
        {date !== today && (
          <button type="button" onClick={() => set({ date: today })} className="text-sm font-semibold text-primary-ink underline">
            {tr("workBackToToday")}
          </button>
        )}
        <ZonePills
          label={tr("zoneLabel")}
          allLabel={tr("filterZoneAll")}
          zones={(data?.zones ?? []).map((z) => zoneKey(z.zone, z.side))}
          value={zone}
          onChange={(z) => set({ zone: z })}
        />
      </div>

      {report.isError && !data && <ErrorState error={report.error} onRetry={() => report.refetch()} />}
      {report.isPending && <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-40 animate-pulse rounded-lg bg-surface-alt" />)}</div>}
      {data && zones.length === 0 && <p className="text-sm text-muted">{tr("workNoZones")}</p>}

      {data && (
        <div className={`space-y-4 ${report.isPlaceholderData ? "opacity-60" : ""}`}>
          {zones.length > 0 && <WorkSummaryCard summary={summarizeWork(data, zone)} span={data.span} />}
          {zones.map((z) => (
            <ZoneCard key={zoneKey(z.zone, z.side)} zone={z} report={data} defs={taskDefs.data} lang={lang} tr={tr} />
          ))}
        </div>
      )}
    </div>
  );
}

function ZoneCard({ zone: z, report, defs, lang, tr }: {
  zone: WorkReport["zones"][number];
  report: WorkReport;
  defs: Parameters<typeof taskLabel>[1];
  lang: Lang;
  tr: Tr;
}) {
  const key = zoneKey(z.zone, z.side);
  const mine = <T extends { zone: string; side: string }>(rows: T[]) => rows.filter((r) => r.zone === z.zone && r.side === z.side);
  const watering = mine(report.watering);
  const sprays = mine(report.sprays);
  const logs = mine(report.logs);
  const caseTodos = mine(report.caseTodos);
  const careTodos = mine(report.careTodos);

  // The days the period covers, up to today (later days of this week haven't happened).
  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = report.from; d <= report.to; d = addDays(d, 1)) out.push(d);
    return out;
  }, [report.from, report.to]);
  const pastDays = days.filter((d) => d <= report.today);
  const wateredDays = new Set(watering.map((w) => w.day));
  const liveSprays = sprays.filter((s) => !s.voided_at);
  const pending = caseTodos.length + careTodos.length;
  const overdue = caseTodos.filter((c) => c.overdue).length + careTodos.filter((c) => c.overdue).length;
  const allWatered = pastDays.every((d) => wateredDays.has(d));

  return (
    <section className="rounded-lg border border-line bg-surface p-4" data-testid={`work-zone-${key}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-ink">📍 {tr("zoneLabel")} {key}</h2>
        <span className="text-sm text-muted">{tr("treeCount", { n: z.trees })}</span>
      </div>
      {/* At-a-glance line: the owner's question is "is this zone done?" */}
      <div className="mb-4 flex flex-wrap gap-2 text-sm font-semibold">
        <Chip ok={allWatered}>💧 {report.span === "day" ? (allWatered ? "✓" : "✗") : `${pastDays.filter((d) => wateredDays.has(d)).length}/${pastDays.length}`}</Chip>
        <Chip ok={liveSprays.length > 0 ? true : null}>🚿 {liveSprays.length}</Chip>
        <Chip ok={logs.length > 0 ? true : null}>📝 {logs.length}</Chip>
        <Chip ok={pending === 0 ? true : overdue > 0 ? false : null}>⏳ {pending}</Chip>
      </div>

      <Section title={`💧 ${tr("workWatering")}`}>
        {report.span === "day" ? (
          watering.length > 0 ? watering.map((w) => (
            <p key={w.routine_log_id} className="text-sm text-body">
              <span className="font-semibold text-primary-ink">✓</span> {formatTime(w.created_at, lang)} · {w.worker_name}
              {w.duration_minutes ? ` · ${tr("workMinutes", { n: w.duration_minutes })}` : ""}{w.note ? ` · ${w.note}` : ""}
            </p>
          )) : <p className="text-sm font-semibold text-warning-ink">✗ {tr("workNotWatered")}</p>
        ) : (
          <>
            <p className="mb-2 text-sm text-body">{tr("workWateredDays", { n: pastDays.filter((d) => wateredDays.has(d)).length, total: pastDays.length })}</p>
            <div className="grid grid-cols-7 gap-1">
              {days.map((d) => {
                const w = watering.find((x) => x.day === d);
                const future = d > report.today;
                return (
                  <div key={d} title={w ? `${w.worker_name} · ${formatTime(w.created_at, lang)}` : undefined}
                    className={`rounded-md px-1 py-1 text-center text-xs ${future ? "bg-surface-alt text-muted" : w ? "bg-primary-tint text-primary-ink" : "bg-warning-tint text-warning-ink"}`}>
                    <div>{formatWeekdayDay(d, lang)}</div>
                    <div className="font-bold">{future ? "–" : w ? "✓" : "✗"}</div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Section>

      <Section title={`🚿 ${tr("zoneSprayTitle")}`}>
        {sprays.length === 0 ? <p className="text-sm text-muted">{tr("workNoSpray")}</p> : (
          <ul className="space-y-3">
            {sprays.map((s) => <SprayRow key={s.spray_id} spray={s} report={report} lang={lang} tr={tr} />)}
          </ul>
        )}
      </Section>

      <Section title={`📝 ${tr("workTreeWork")}`}>
        <TreeWork logs={logs} span={report.span} defs={defs} lang={lang} tr={tr} />
      </Section>

      <Section title={`⏳ ${tr("workPending")}`} hint={tr("workPendingHint")} last>
        {pending === 0 ? <p className="text-sm text-muted">{tr("workNothingPending")}</p> : (
          <div className="space-y-3">
            {caseTodos.length > 0 && (
              <ExpandList
                title={`🩺 ${tr("workProblemTodos")}`}
                summary={summaryText(caseTodos.length, caseTodos.filter((c) => c.overdue).length, tr)}
                items={caseTodos}
                tr={tr}
                render={(c) => (
                  <Link key={c.todo_key} href={`/problems/${c.case_id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm text-body active:bg-surface-alt">
                    <span className="min-w-0">
                      <span className="font-semibold">{c.tree_id}</span> · {c.problem.icon} {t({ th: c.problem.name_th, my: c.problem.name_my, en: c.problem.name_en }, lang)}
                      {" · "}{tr(c.kind === "treat" ? "workTreat" : "workCheck")}
                    </span>
                    <DueBadge overdue={c.overdue} date={c.due_date} lang={lang} tr={tr} />
                  </Link>
                )}
              />
            )}
            {careTodos.length > 0 && (
              <ExpandList
                title={`🌱 ${tr("workPlanTodos")}`}
                summary={summaryText(careTodos.length, careTodos.filter((c) => c.overdue).length, tr)}
                items={careTodos}
                tr={tr}
                render={(c) => (
                  <Link key={c.todo_key} href={`/trees/${encodeURIComponent(c.tree_id)}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm text-body active:bg-surface-alt">
                    <span className="min-w-0">
                      <span className="font-semibold">{c.tree_id}</span> · {c.step_id} {t({ th: c.title_th, my: c.title_my, en: c.title_en }, lang)}
                    </span>
                    <DueBadge overdue={c.overdue} date={c.end_date} lang={lang} tr={tr} />
                  </Link>
                )}
              />
            )}
          </div>
        )}
      </Section>
    </section>
  );
}

function summaryText(n: number, overdue: number, tr: Tr) {
  return overdue > 0 ? `${tr("workPendingCount", { n })} · ${tr("workOverdueCount", { n: overdue })}` : tr("workPendingCount", { n });
}

/** ok: true = done (green), false = needs attention (amber), null = neutral. */
function Chip({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  const cls = ok === true ? "bg-primary-tint text-primary-ink" : ok === false ? "bg-warning-tint text-warning-ink" : "bg-surface-alt text-body";
  return <span className={`rounded-full px-3 py-1 ${cls}`}>{children}</span>;
}

function Section({ title, hint, last, children }: { title: string; hint?: string; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={last ? "" : "mb-4 border-b border-line pb-4"}>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <div className="mt-2">{children}</div>
    </div>
  );
}

function DueBadge({ overdue, date, lang, tr }: { overdue: boolean; date: string; lang: Lang; tr: Tr }) {
  return (
    <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${overdue ? "bg-warning-tint text-warning-ink" : "bg-surface-alt text-muted"}`}>
      {overdue ? `${tr("workOverdue")} · ` : ""}{formatDate(date, lang)}
    </span>
  );
}

function SprayRow({ spray: s, report, lang, tr }: { spray: WorkReport["sprays"][number]; report: WorkReport; lang: Lang; tr: Tr }) {
  const where = s.whole_zone
    ? tr("zoneSprayWhole", { zone: zoneKey(s.zone, s.side) })
    : tr("zoneSprayRowsLabel", { zone: zoneKey(s.zone, s.side), from: s.row_from, to: s.row_to });
  // Several kinds once 032 is applied (spray_kinds); one before it.
  const kinds = s.spray_kinds?.length ? s.spray_kinds : s.spray_kind ? [s.spray_kind] : [];
  const products = s.products.map((p) => {
    const n = report.products[p];
    return n ? t(n, lang) : p;
  });
  return (
    <li className={s.voided_at ? "opacity-60" : ""} data-testid="work-spray">
      <p className="text-sm font-semibold text-ink">
        {sprayKindIcon(kinds[0])} {kinds.map((k) => tr(`sprayKind_${k}` as DictKey)).join(", ")}{kinds.length ? " · " : ""}{where}
        {s.voided_at && <span className="ml-2 font-normal text-muted">({tr("zoneSprayVoided")})</span>}
      </p>
      <p className="text-sm text-muted">
        {report.span === "week" ? formatDateTime(s.sprayed_at, lang) : formatTime(s.sprayed_at, lang)} · {s.worker_name}
      </p>
      {(products.length > 0 || s.amount !== null) && (
        <p className="text-sm text-body">
          🧴 {products.join(", ")}{s.amount !== null ? `${products.length ? " · " : ""}${s.amount} ${s.unit ?? ""}` : ""}
        </p>
      )}
      {s.note && <p className="text-sm text-body">📝 {s.note}</p>}
      {s.photo_urls.length > 0 && (
        <div className="mt-1 flex gap-2">
          {s.photo_urls.map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={tr("photoAlt")} className="h-16 w-16 rounded-md border border-line object-cover" />
            </a>
          ))}
        </div>
      )}
    </li>
  );
}

/** Tree records grouped by task; each group opens to its records, each record to its log. */
function TreeWork({ logs, span, defs, lang, tr }: {
  logs: WorkReport["logs"]; span: Span; defs: Parameters<typeof taskLabel>[1]; lang: Lang; tr: Tr;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (logs.length === 0) return <p className="text-sm text-muted">{tr("workNoTreeWork")}</p>;
  const groups = new Map<string, WorkReport["logs"]>();
  for (const l of logs) groups.set(l.task_def_id, [...(groups.get(l.task_def_id) ?? []), l]);
  return (
    <ul className="space-y-2">
      {[...groups.entries()].map(([taskDefId, rows]) => {
        const trees = new Set(rows.map((r) => r.tree_id)).size;
        const byWorker = new Map<string, number>();
        for (const r of rows) byWorker.set(r.worker_name ?? "—", (byWorker.get(r.worker_name ?? "—") ?? 0) + 1);
        const isOpen = open === taskDefId;
        return (
          <li key={taskDefId} className="rounded-md bg-surface-alt">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : taskDefId)}
              className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{taskLabel(taskDefId, defs, lang)}</span>
                <span className="block text-xs text-muted">
                  {[...byWorker.entries()].map(([name, n]) => `${name} ×${n}`).join(" · ")}
                </span>
              </span>
              <span className="flex-shrink-0 text-sm font-semibold text-body">
                {tr("workRecordsOnTrees", { n: rows.length, trees })} {isOpen ? "▲" : "▼"}
              </span>
            </button>
            {isOpen && (
              <ul className="border-t border-line px-1 py-1">
                {rows.map((r) => (
                  <li key={r.log_id}>
                    <Link href={`/logs/${r.log_id}`} className="flex justify-between gap-2 rounded-md px-2 py-2 text-sm text-body active:bg-surface">
                      <span>
                        <span className="font-semibold">{r.tree_id}</span> · {r.worker_name ?? "—"}
                        {r.qr_value === "" && <span className="ml-1 text-xs text-muted">({tr("workNotScanned")})</span>}
                        {r.validation_status === "flagged" && <span className="ml-1" aria-hidden>⚠️</span>}
                      </span>
                      <span className="flex-shrink-0 text-muted">
                        {span === "week" ? formatDateTime(r.submitted_at, lang) : formatTime(r.submitted_at, lang)} ›
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ExpandList<T>({ title, summary, items, render, tr }: {
  title: string; summary: string; items: T[]; render: (item: T) => React.ReactNode; tr: Tr;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, LIST_PREVIEW);
  return (
    <div>
      <p className="text-sm font-semibold text-body">{title} <span className="font-normal text-muted">· {summary}</span></p>
      <div className="mt-1">{shown.map(render)}</div>
      {items.length > LIST_PREVIEW && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-11 text-sm font-semibold text-primary-ink underline">
          {all ? tr("workShowLess") : tr("workShowAll", { n: items.length })}
        </button>
      )}
    </div>
  );
}
