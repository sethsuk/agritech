"use client";

import { BackLink } from "@/components/BackLink";
import { useMemo, useState } from "react";
import { photoUrls } from "@/lib/photoValue";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage, taskLabel } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { qk, useProblem, useTaskDefs, useWorkers, type ProblemDetail } from "@/lib/client/queries";
import { formatDate, formatDateTime } from "@/lib/time";
import { zoneKey } from "@/lib/treeId";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FieldValue } from "@/components/FieldValue";
import { InfoTip } from "@/components/InfoTip";
import { PhotoCapture } from "@/components/worker/PhotoCapture";
import { DueLabel } from "@/components/worker/CaseTodoLink";
import { ProductChips } from "@/components/worker/ProductChips";
import { CaseStatusBadge } from "@/components/manager/CaseStatusBadge";
import type { DbTaskDefinition } from "@/types/database";
import { personName } from "@/lib/personName";

type Action = "set_severity" | "set_problem_type" | "extend" | "close" | "reopen";

/**
 * One problem case, for the crew lead (a manager account): what was reported, every
 * treatment and check with its photos, the plan's to-dos (assignable to a worker), photos
 * side by side for before/after, and the actions — severity, diagnosis, extend the plan,
 * close (with a photo) or reopen.
 */
export default function ProblemCasePage() {
  const { caseId } = useParams<{ caseId: string }>();
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const detail = useProblem(caseId);
  const defs = useTaskDefs();

  if (detail.isPending) {
    return <div className="mx-auto max-w-4xl space-y-3 px-4 py-6">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />)}</div>;
  }
  if (detail.isError || !detail.data) {
    return <div className="mx-auto max-w-4xl px-4 py-6"><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></div>;
  }
  const d = detail.data;
  const c = d.case;
  const live = c.status === "open" || c.status === "ready_to_close";

  const refresh = () => {
    for (const key of [qk.problem(caseId), qk.problems, qk.overview, qk.alerts, qk.tree(c.tree_id), qk.trees]) {
      queryClient.invalidateQueries({ queryKey: key });
    }
  };

  async function act(action: Action, extra: Record<string, unknown> = {}): Promise<boolean> {
    try {
      await api(`/api/manager/problems/${caseId}`, { method: "PATCH", json: { action, ...extra } });
      toast.success(tr(`caseActionDone_${action}`));
      refresh();
      return true;
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang), { duration: 6000 });
      return false;
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <BackLink fallback="/problems" />

      <div className="mb-6 rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-xl font-bold text-ink">
              <span aria-hidden>{c.icon}</span>{t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}
            </h1>
            <p className="mt-1 text-sm text-muted">
              <Link href={`/trees/${c.tree_id}`} className="font-semibold text-primary-ink hover:underline">{tr("treeTitlePrefix")} {c.tree_id}</Link>
              {" · "}{zoneKey(c.zone, c.side)} · {tr("problemOpenedOn", { date: formatDate(c.opened_at, lang) })}
              {c.reported_by_name ? ` · ${c.reported_by_name}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <CaseStatusBadge row={{ status: c.status, overdue_count: d.todos.filter((x) => x.overdue).length, oldest_overdue: d.todos.find((x) => x.overdue)?.due_date ?? null, next_due: d.todos.find((x) => !x.done && !x.overdue)?.due_date ?? null }} />
            {c.severity && <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">{tr("severityLevel", { n: c.severity })}</span>}
          </div>
        </div>
        <RefreshBar updatedAt={detail.dataUpdatedAt || undefined} fetching={detail.isFetching} onRefresh={() => detail.refetch()} />
      </div>

      {c.status === "ready_to_close" && (
        <p className="mb-4 rounded-lg border-2 border-primary bg-primary-tint p-3 text-sm font-semibold text-primary-ink">🏁 {tr("caseReadyBanner")}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Todos d={d} defs={defs.data} live={live} onChanged={refresh} />
          <PhotoCompare d={d} defs={defs.data} />
          <Timeline d={d} defs={defs.data} />
        </div>
        {/* On a phone the actions come after the plan — except when a worker has proposed
            closing: then closing is the job, so they come first. */}
        <aside className={`space-y-4 ${c.status === "ready_to_close" ? "order-first lg:order-none" : ""}`}>
          {live ? <Actions d={d} act={act} /> : c.status === "closed" ? (
            <div className="rounded-lg border border-line bg-surface p-4">
              <p className="font-semibold text-ink">✓ {tr("caseClosedOn", { date: c.closed_at ? formatDate(c.closed_at, lang) : "—" })}</p>
              {c.close_note && <p className="mt-1 text-sm text-body">“{c.close_note}”</p>}
              {c.close_photo_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <a href={c.close_photo_url} target="_blank" rel="noreferrer"><img src={c.close_photo_url} alt={tr("photoAlt")} className="mt-2 h-40 w-full rounded-lg object-cover" /></a>
              )}
              <ReopenButton act={act} />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------

function Actions({ d, act }: { d: ProblemDetail; act: (a: Action, extra?: Record<string, unknown>) => Promise<boolean> }) {
  const { lang, tr } = useT();
  const c = d.case;
  const [diagnosis, setDiagnosis] = useState(c.problem_type_id);
  const [confirm, setConfirm] = useState<null | "extend" | "diagnose">(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (a: Action, extra?: Record<string, unknown>) => { setBusy(true); try { return await act(a, extra); } finally { setBusy(false); } };

  return (
    <>
      <div className="rounded-lg border border-line bg-surface p-4">
        <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-ink">⚠️ {tr("setSeverityLabel")} <InfoTip text={tr("severityHelp")} /></p>
        <div className="grid grid-cols-4 gap-2">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" disabled={busy} aria-pressed={c.severity === n} onClick={() => run("set_severity", { severity: n })}
              className={`min-h-11 rounded-lg text-base font-semibold ${c.severity === n ? "bg-warning text-white" : "border border-line bg-surface-alt text-body"}`}>
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface p-4">
        <label htmlFor="diagnosis" className="mb-2 block text-sm font-semibold text-ink">🩺 {tr("diagnosisLabel")}</label>
        <select id="diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className="h-11 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink">
          {d.problemTypes.map((p) => <option key={p.problem_type_id} value={p.problem_type_id}>{p.icon} {t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang)}</option>)}
        </select>
        <button type="button" disabled={busy || diagnosis === c.problem_type_id} onClick={() => setConfirm("diagnose")}
          className="mt-2 min-h-11 w-full rounded-lg border border-line text-sm font-semibold text-body disabled:opacity-50">
          {tr("changeDiagnosisButton")}
        </button>
        <button type="button" disabled={busy} onClick={() => setConfirm("extend")} className="mt-2 min-h-11 w-full rounded-lg border border-line text-sm font-semibold text-body">
          ↻ {tr("extendPlanButton")}
        </button>
      </div>

      <div className={`rounded-lg p-4 ${c.status === "ready_to_close" ? "border-2 border-primary bg-surface" : "border border-line bg-surface"}`}>
        <p className="mb-2 text-sm font-semibold text-ink">🏁 {tr("closeCaseTitle")}</p>
        <p className="mb-2 text-xs text-muted">{tr("closeCaseHint")}</p>
        <PhotoCapture photoUrl={photo} onChange={setPhoto} />
        <label className="mt-2 block">
          <span className="text-xs text-muted">{tr("alertNoteLabel")}</span>
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm" />
        </label>
        <button type="button" disabled={busy || !photo} onClick={async () => { if (await run("close", { photoUrl: photo, note: note || undefined })) { setPhoto(null); setNote(""); } }}
          className="mt-3 min-h-11 w-full rounded-lg bg-primary text-sm font-semibold text-white disabled:bg-surface-press">
          {tr("closeCaseButton")}
        </button>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "extend" ? tr("extendPlanButton") : tr("changeDiagnosisButton")}
        message={confirm === "extend" ? tr("extendPlanConfirm") : tr("changeDiagnosisConfirm")}
        confirmLabel={tr("confirmAction")}
        onConfirm={() => {
          const which = confirm;
          setConfirm(null);
          if (which === "extend") run("extend");
          else run("set_problem_type", { problemType: diagnosis });
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

function ReopenButton({ act }: { act: (a: Action) => Promise<boolean> }) {
  const { tr } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-3 min-h-11 w-full rounded-lg border border-line text-sm font-semibold text-body">↺ {tr("reopenCaseButton")}</button>
      <ConfirmDialog open={open} title={tr("reopenCaseButton")} message={tr("reopenCaseConfirm")} confirmLabel={tr("confirmAction")}
        onConfirm={() => { setOpen(false); act("reopen"); }} onCancel={() => setOpen(false)} />
    </>
  );
}

// ---------------------------------------------------------------------------------------

/** The plan's to-dos (due / done) and who the whole case is assigned to (anyone, or one worker; 036). */
function Todos({ d, defs, live, onChanged }: { d: ProblemDetail; defs: DbTaskDefinition[] | undefined; live: boolean; onChanged: () => void }) {
  // The treat form's product options carry the photo, name and shelf hint of each product.
  const productOptions = defs?.find((x) => x.task_type === "problem_treat")?.fields.find((f) => f.type === "product_picker")?.options ?? [];
  const { lang, tr } = useT();
  const workers = useWorkers();
  // In plan order, like the plan itself (farm, Dec 2026): done steps stay in place, so the
  // finished ones read at the top and what's next follows. Same day: treat before check;
  // the severity follow-ups (no plan step) by their due date among them.
  const todos = [...d.todos].sort((a, b) =>
    a.due_date.localeCompare(b.due_date)
    || (a.day_offset ?? Infinity) - (b.day_offset ?? Infinity)
    || Number(a.kind !== "treat") - Number(b.kind !== "treat")
    || (a.step_id ?? "").localeCompare(b.step_id ?? ""));

  // Owner (Dec 2026): assign the whole problem, not a worker per to-do — every to-do of it,
  // the rolling follow-ups too, then tops that worker's /today.
  const assignable = (workers.data ?? []).filter((w) => w.active && w.users?.role !== "owner");
  async function assign(workerId: string) {
    const url = `/api/manager/problems/${d.case.case_id}/assignee`;
    try {
      if (workerId) await api(url, { method: "PUT", json: { workerId } });
      else await api(url, { method: "DELETE" });
      const who = assignable.find((w) => w.worker_id === workerId);
      toast.success(workerId ? tr("caseAssignedToast", { name: personName(who?.users) }) : tr("todoUnassignedToast"));
      onChanged();
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang));
    }
  }

  return (
    <section>
      <h2 className="mb-2 flex items-center gap-1 font-semibold text-ink">📋 {tr("casePlanTitle")} <InfoTip text={tr("help_casePlan")} /></h2>
      {live && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3 text-sm text-body">
          <span aria-hidden className="font-semibold">👤 {tr("assignToLabel")}</span>
          <select
            aria-label={tr("assignToLabel")}
            data-testid="case-assignee"
            value={d.assignee?.worker_id ?? ""}
            onChange={(e) => assign(e.target.value)}
            className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-sm text-ink sm:h-9"
          >
            <option value="">{tr("assignAnyone")}</option>
            {/* A deactivated assignee still shows, so the select never claims "anyone". */}
            {d.assignee && !assignable.some((w) => w.worker_id === d.assignee!.worker_id) && (
              <option value={d.assignee.worker_id}>{personName(d.assignee.users)}</option>
            )}
            {assignable.map((w) => (
              <option key={w.worker_id} value={w.worker_id}>{personName(w.users)}</option>
            ))}
          </select>
          <InfoTip text={tr("help_caseAssignee")} />
        </div>
      )}
      {!live || todos.length === 0 ? (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          {live && d.case.status === "open" ? tr("noTodosLeft") : tr("casePlanPaused")}
        </p>
      ) : (
        <ul className="space-y-2">
          {todos.map((td) => (
            <li key={td.todo_key} data-testid="case-todo" data-done={td.done} className={`rounded-lg border p-3 ${td.overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"} ${td.done ? "opacity-70" : ""}`}>
              <div className="flex items-start gap-2">
                <span aria-hidden className="text-xl">{td.kind === "treat" ? "💊" : "🔍"}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">
                    {tr(td.kind === "treat" ? "todoTreat" : "todoCheck")}
                    {td.day_offset !== null ? ` · ${tr("dayN", { n: td.day_offset })}` : ""}: {t({ th: td.action_th, my: td.action_my, en: td.action_en }, lang)}
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                    <DueLabel todo={td} />
                    {!td.confirmed && <span className="text-muted">📝 {tr("stepDraftBadge")}</span>}
                  </p>
                  {td.suggested_products.length > 0 && (
                    <div className="mt-2"><ProductChips productIds={td.suggested_products} options={productOptions} /></div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------

type Photo = { url: string; at: string; who: string | null; label: string; severity: string | null };

/** Every photo on the case, oldest first; pick any two to compare side by side. */
function PhotoCompare({ d, defs }: { d: ProblemDetail; defs: DbTaskDefinition[] | undefined }) {
  const { lang, tr } = useT();
  const photos = useMemo<Photo[]>(() => {
    const out: Photo[] = [];
    for (const log of d.logs) {
      const def = defs?.find((x) => x.task_def_id === log.task_def_id);
      for (const f of def?.fields ?? []) {
        const v = log.form_data[f.field_id];
        if (f.type !== "photo") continue;
        for (const url of photoUrls(v)) {
          out.push({ url, at: log.submitted_at, who: log.worker_name, label: t(f.label, lang),
            severity: typeof log.form_data.severity === "string" ? log.form_data.severity : null });
        }
      }
    }
    for (const a of d.actions) {
      if (a.action === "close" && a.photo_url) out.push({ url: a.photo_url, at: a.at, who: a.users ? personName(a.users) : null, label: tr("closeCaseTitle"), severity: null });
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }, [d, defs, lang, tr]);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const r = right ?? photos.length - 1;

  const pane = (i: number, set: (i: number) => void, label: string) => {
    const p = photos[i];
    return (
      <div className="min-w-0 flex-1">
        <select aria-label={label} value={i} onChange={(e) => set(Number(e.target.value))} className="mb-2 h-9 w-full rounded-lg border border-line bg-surface px-1 text-xs">
          {photos.map((ph, j) => <option key={j} value={j}>{formatDateTime(ph.at, lang)} · {ph.label}</option>)}
        </select>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.label} className="aspect-square max-h-80 w-full rounded-lg border border-line object-cover" /></a>
        <p className="mt-1 text-xs text-muted">
          {formatDateTime(p.at, lang)}{p.who ? ` · ${p.who}` : ""}{p.severity ? ` · ${tr("severityLevel", { n: p.severity })}` : ""}
        </p>
      </div>
    );
  };

  return (
    <section>
      <h2 className="mb-2 font-semibold text-ink">📸 {tr("photoCompareTitle")} ({photos.length})</h2>
      <div className={`flex gap-3 ${photos.length === 1 ? "max-w-xs" : ""}`}>
        {pane(left, setLeft, tr("photoBefore"))}
        {photos.length > 1 && pane(r, setRight, tr("photoAfter"))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------

/** Report, treatments, checks and the manager's actions in time order. */
function Timeline({ d, defs }: { d: ProblemDetail; defs: DbTaskDefinition[] | undefined }) {
  const { lang, tr } = useT();
  const items = [
    ...d.logs.map((l) => ({ kind: "log" as const, at: l.submitted_at, l })),
    ...d.actions.map((a) => ({ kind: "action" as const, at: a.at, a })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const typeName = (id: string | null) => {
    const p = d.problemTypes.find((x) => x.problem_type_id === id);
    return p ? t({ th: p.name_th, my: p.name_my, en: p.name_en }, lang) : id ?? "—";
  };

  return (
    <section>
      <h2 className="mb-2 font-semibold text-ink">🕑 {tr("caseHistoryTitle")}</h2>
      <ol className="space-y-2">
        {items.map((it) => it.kind === "log" ? (
          <li key={it.l.log_id} className="rounded-lg border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/logs/${it.l.log_id}`} className="text-sm font-semibold text-primary-ink hover:underline">
                {taskLabel(it.l.task_def_id, defs, lang)}{it.l.latest_correction_id ? ` · ${tr("correctedBadge")}` : ""}
              </Link>
              {/* Another worker's report of the same problem, added to this case (035). */}
              {it.l.task_type === "problem_report" && it.l.log_id !== d.case.report_log_id && (
                <span className="rounded-full bg-status-tint px-2 py-0.5 text-xs font-semibold text-status-ink" data-testid="added-report">
                  {tr("addedReportBadge")}
                </span>
              )}
              <span className="text-xs text-muted">{formatDateTime(it.l.submitted_at, lang)}{it.l.worker_name ? ` · ${it.l.worker_name}` : ""}</span>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
              {(defs?.find((x) => x.task_def_id === it.l.task_def_id)?.fields ?? [])
                .filter((f) => it.l.form_data[f.field_id] !== undefined)
                .map((f) => (
                  <div key={f.field_id} className="min-w-0">
                    <dt className="truncate text-xs text-muted">{f.label_icon} {t(f.label, lang)}</dt>
                    <dd className="text-sm font-semibold text-ink"><FieldValue field={f} value={it.l.form_data[f.field_id]} /></dd>
                  </div>
                ))}
            </dl>
          </li>
        ) : (
          <li key={it.a.action_id} className="rounded-lg border border-dashed border-line bg-surface-alt p-3 text-sm">
            <span className="font-semibold text-ink">👤 {personName(it.a.users)}: {tr(`caseAction_${it.a.action}`)}</span>
            {it.a.severity !== null && <span className="text-body"> → {tr("severityLevel", { n: it.a.severity })}</span>}
            {it.a.problem_type_id && <span className="text-body"> → {typeName(it.a.problem_type_id)}</span>}
            {it.a.note && <span className="text-body"> · “{it.a.note}”</span>}
            <span className="block text-xs text-muted">{formatDateTime(it.a.at, lang)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
