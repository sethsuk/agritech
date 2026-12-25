"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BackLink } from "@/components/BackLink";
import { ErrorState } from "@/components/QueryState";
import { InfoTip } from "@/components/InfoTip";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PlanPreview } from "@/components/manager/PlanPreview";
import { api, errorBody } from "@/lib/client/api";
import { qk, useProblemReport, useTaskDefs, type ProblemReportDetail } from "@/lib/client/queries";
import { errorMessage } from "@/lib/i18n/labels";
import { useT } from "@/lib/i18n/LanguageContext";
import { t } from "@/lib/i18n/t";
import { photoUrls } from "@/lib/photoValue";
import { bkkDate, formatDateTime, todayBkk } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";
import type { DbTaskDefinition, TaskFieldOption } from "@/types/database";

type Row = { problemType: string; severity: number };
const MAX_ROWS = 10;

/**
 * Sort one worker report (farm, Dec 2026: workers can't diagnose, they only report). The
 * supervisor looks at the photos and turns the report into one or more problems — each row
 * opens a case and starts its plan now, or joins the case already live on the tree — or
 * marks it "no problem found". All or nothing (sort_problem_report, 042). Each picked problem
 * shows its plan and medicine right away (PlanPreview), and so does each sorted one.
 */
export default function SortReportPage() {
  const { logId } = useParams<{ logId: string }>();
  const { tr } = useT();
  const detail = useProblemReport(logId);
  // The treat form's product options carry each product's photo, name and shelf hint.
  const products = treatProducts(useTaskDefs().data);

  if (detail.isPending) {
    return <div className="mx-auto max-w-3xl space-y-3 px-4 py-6">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />)}</div>;
  }
  if (detail.isError || !detail.data) {
    return <div className="mx-auto max-w-3xl px-4 py-6"><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></div>;
  }
  const d = detail.data;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <BackLink fallback="/problems" />
      <h1 className="mb-4 text-xl font-bold text-ink">🩺 {tr("sortReportTitle")}</h1>
      <ReportCard d={d} />
      {d.review ? <Sorted d={d} products={products} /> : <SortForm d={d} logId={logId} products={products} />}
    </div>
  );
}

function ReportCard({ d }: { d: ProblemReportDetail }) {
  const { lang, tr } = useT();
  const r = d.report;
  const photos = photoUrls(r.form_data?.photo_spot);
  const note = typeof r.form_data?.note === "string" ? r.form_data.note.trim() : "";
  return (
    <div className="mb-6 rounded-lg border border-line bg-surface p-4" data-testid="report-card">
      <p className="text-sm text-muted">
        <Link href={`/trees/${r.tree_id}`} className="font-semibold text-primary-ink hover:underline">{tr("treeTitlePrefix")} {r.tree_id}</Link>
        {" · "}{zoneKey(r.zone, r.side)} · {formatDateTime(r.submitted_at, lang)}
        {r.worker_name ? ` · 👤 ${r.worker_name}` : ""}
      </p>
      {r.severity && (
        <p className="mt-2"><span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">{tr("severityLevel", { n: r.severity })}</span></p>
      )}
      {note && <p className="mt-2 text-sm text-body">“{note}”</p>}
      {photos.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={tr("photoAlt")} className="aspect-square w-full rounded-lg object-cover" />
            </a>
          ))}
        </div>
      )}
      {d.liveCases.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="mb-2 text-xs font-semibold text-muted">{tr("sortLiveOnTree")}</p>
          <ul className="space-y-1">
            {d.liveCases.map((c) => (
              <li key={c.case_id}>
                <Link href={`/problems/${c.case_id}`} className="inline-flex min-h-11 items-center gap-2 text-sm text-primary-ink hover:underline sm:min-h-0">
                  <span aria-hidden>{c.icon}</span>{t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}
                  {c.severity ? ` · ${tr("severityLevel", { n: c.severity })}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function treatProducts(defs: DbTaskDefinition[] | undefined): TaskFieldOption[] {
  return defs?.find((x) => x.task_type === "problem_treat")?.fields.find((f) => f.type === "product_picker")?.options ?? [];
}

/** A problem's plan, or — when it is already live on the tree — a link to that case's plan. */
function RowPlan({ d, problemType, products }: { d: ProblemReportDetail; problemType: string; products: TaskFieldOption[] }) {
  const { tr } = useT();
  const live = d.liveCases.find((c) => c.problem_type_id === problemType);
  if (live) {
    return (
      <Link href={`/problems/${live.case_id}`} data-testid="sort-live-plan"
        className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink hover:underline">
        {tr("seeCasePlan")}
      </Link>
    );
  }
  // Identifying it now starts the plan today.
  return <PlanPreview steps={(d.steps ?? []).filter((s) => s.problem_type_id === problemType)} options={products} startsOn={todayBkk()} />;
}

function SortForm({ d, logId, products }: { d: ProblemReportDetail; logId: string; products: TaskFieldOption[] }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const start = d.report.severity ?? 2;
  const [rows, setRows] = useState<Row[]>([{ problemType: "", severity: start }]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmNone, setConfirmNone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const liveIds = new Set(d.liveCases.map((c) => c.problem_type_id));
  const picked = rows.map((r) => r.problemType).filter(Boolean);
  const duplicate = picked.length !== new Set(picked).size;
  const ready = rows.length > 0 && rows.every((r) => r.problemType) && !duplicate;

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit(problems: Row[]) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/manager/problems/reports/${logId}`, { method: "POST", json: { problems, note: note.trim() || undefined } });
      toast.success(problems.length ? tr("sortDoneToast", { n: problems.length }) : tr("sortNoProblemToast"));
      for (const key of [qk.problemReports, qk.problemReport(logId), qk.problems, qk.overview, qk.alerts, qk.trees,
        qk.tree(d.report.tree_id), qk.workerTree(d.report.tree_id), qk.staffProgress, ["work"], qk.today]) {
        queryClient.invalidateQueries({ queryKey: key });
      }
    } catch (err) {
      setError(errorMessage(errorBody(err), lang));
    } finally {
      setBusy(false);
      setConfirmNone(false);
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface p-4" data-testid="sort-form">
      <p className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-body">
        {tr("sortWhatIsIt")} <InfoTip text={tr("help_sortReport")} />
      </p>
      <div className="space-y-3">
        {rows.map((row, i) => (
          <div key={i} className="rounded-lg bg-surface-alt p-3" data-testid="sort-row">
            <label className="mb-1 block text-xs font-semibold text-muted" htmlFor={`sort-type-${i}`}>{tr("sortProblemLabel", { n: i + 1 })}</label>
            <select id={`sort-type-${i}`} data-testid={`sort-type-${i}`} value={row.problemType}
              onChange={(e) => update(i, { problemType: e.target.value })}
              className="h-11 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink">
              <option value="">{tr("sortPickProblem")}</option>
              {d.problemTypes.map((p) => (
                <option key={p.problem_type_id} value={p.problem_type_id}>
                  {p.icon} {t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang)}{liveIds.has(p.problem_type_id) ? ` — ${tr("sortAlreadyLive")}` : ""}
                </option>
              ))}
            </select>
            <p className="mb-1 mt-3 text-xs font-semibold text-muted">{tr("severityLabel")}</p>
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={tr("severityLabel")}>
              {[1, 2, 3, 4].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={row.severity === n} data-testid={`sort-sev-${i}-${n}`}
                  onClick={() => update(i, { severity: n })}
                  className={`h-11 rounded-lg border text-sm font-semibold ${row.severity === n ? "border-primary bg-primary-tint text-primary-ink" : "border-line bg-surface text-body"}`}>
                  {n}
                </button>
              ))}
            </div>
            {row.problemType && <RowPlan d={d} problemType={row.problemType} products={products} />}
            {rows.length > 1 && (
              <button type="button" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                className="mt-2 min-h-11 text-sm text-warning-ink hover:underline">✕ {tr("sortRemoveRow")}</button>
            )}
          </div>
        ))}
      </div>
      {duplicate && <p className="mt-2 text-sm text-warning-ink">{tr("sortDuplicate")}</p>}
      {rows.length < MAX_ROWS && (
        <button type="button" data-testid="sort-add-row" onClick={() => setRows((rs) => [...rs, { problemType: "", severity: start }])}
          className="mt-3 min-h-11 w-full rounded-lg border border-dashed border-line text-sm font-semibold text-primary-ink active:bg-surface-alt">
          + {tr("sortAddRow")}
        </button>
      )}
      <label className="mb-1 mt-4 block text-xs font-semibold text-muted" htmlFor="sort-note">{tr("sortNoteLabel")}</label>
      <textarea id="sort-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2}
        className="w-full rounded-lg border border-line bg-surface p-2 text-sm text-ink" />
      {error && <p className="mt-2 text-sm text-warning-ink" role="alert">{error}</p>}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button type="button" data-testid="sort-submit" disabled={!ready || busy} onClick={() => submit(rows)}
          className="h-12 rounded-lg bg-primary px-4 sm:flex-1 text-sm font-bold text-white active:bg-primary-press disabled:opacity-50">
          {tr("sortCreate", { n: rows.length })}
        </button>
        <button type="button" data-testid="sort-no-problem" disabled={busy} onClick={() => setConfirmNone(true)}
          className="h-12 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-body disabled:opacity-50">
          {tr("sortNoProblem")}
        </button>
      </div>
      <ConfirmDialog open={confirmNone} title={tr("sortNoProblem")} message={tr("sortNoProblemConfirm")}
        confirmLabel={tr("sortNoProblem")} onCancel={() => setConfirmNone(false)} onConfirm={() => submit([])} />
    </div>
  );
}

function Sorted({ d, products }: { d: ProblemReportDetail; products: TaskFieldOption[] }) {
  const { lang, tr } = useT();
  const r = d.review!;
  const typeOf = new Map(d.problemTypes.map((p) => [p.problem_type_id, p]));
  return (
    <div className="rounded-lg border border-line bg-surface p-4" data-testid="report-sorted">
      <p className="font-semibold text-ink">
        ✓ {r.outcome === "no_problem" ? tr("sortedNoProblem") : tr("sortedInto", { n: d.cases.length })}
      </p>
      <p className="mt-1 text-xs text-muted">{formatDateTime(r.at, lang)}{r.actor_name ? ` · ${r.actor_name}` : ""}</p>
      {r.note && <p className="mt-2 text-sm text-body">“{r.note}”</p>}
      {d.cases.length > 0 && (
        <ul className="mt-3 space-y-4">
          {d.cases.map((c) => {
            const p = typeOf.get(c.problem_type_id);
            return (
              <li key={c.case_id}>
                <Link href={`/problems/${c.case_id}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-ink hover:underline">
                  <span aria-hidden>{p?.icon}</span>{p ? t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang) : c.problem_type_id} →
                </Link>
                <PlanPreview steps={(d.steps ?? []).filter((s) => s.problem_type_id === c.problem_type_id)} options={products}
                  startsOn={bkkDate(c.plan_started_at ?? r.at)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
