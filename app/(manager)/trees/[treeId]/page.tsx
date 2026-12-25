"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { downloadTreeQrLabel } from "@/lib/qrLabel";
import { useT } from "@/lib/i18n/LanguageContext";
import { alertSubtypeLabel, colorName, COLOR_ICON, errorMessage, flagLabel, taskLabel, validationStatusLabel } from "@/lib/i18n/labels";
import { useTaskDefs, useTreeDetail, qk } from "@/lib/client/queries";
import { api, errorBody } from "@/lib/client/api";
import { formatDate, formatDateTime } from "@/lib/time";
import { validationBadgeClass } from "@/lib/ui/badges";
import { zoneKey } from "@/lib/treeId";
import { sprayKindIcon, sprayKindsOf } from "@/lib/zoneSprayKinds";
import type { GpsFix } from "@/lib/geo";
import type { DateInputState } from "@/components/DateInputDMY";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RequiredLegend } from "@/components/FormField";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState, RefreshBar } from "@/components/QueryState";
import { TreeHealthBadge } from "@/components/manager/TreeHealthBadge";
import { CaseStatusBadge } from "@/components/manager/CaseStatusBadge";
import { t } from "@/lib/i18n/t";
import { GpsField, PlantedDateField, VarietyField, varietyFromStored, varietyOf, type VarietyValue } from "@/components/manager/TreeFields";
import { StartPlanForm } from "@/components/manager/StartPlanForm";
import { GrowthPanel } from "@/components/manager/GrowthPanel";
import { DueLabel } from "@/components/worker/CaseTodoLink";
import { StepProducts } from "@/components/worker/ProductChips";
import type { CarePlanState, CareTodo, CaseTodo, SetState, TaskFieldOption } from "@/types/database";

export default function ManagerTreeDetailPage() {
  const { treeId } = useParams<{ treeId: string }>();
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const detail = useTreeDetail(treeId);
  const taskDefs = useTaskDefs();

  const [variety, setVariety] = useState<VarietyValue>({ choice: "", custom: "" });
  const [planted, setPlanted] = useState<DateInputState>({ iso: null, problem: null });
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState(false);

  const tree = detail.data?.tree;
  // Reset the form only when the saved values change (another tree, or after a save) —
  // not on every refetch: toggling a set or a background refresh used to wipe unsaved
  // edits, including a GPS fix that took a walk to the tree to capture.
  const savedKey = tree ? [tree.tree_id, tree.variety, tree.planted_date, tree.lat, tree.long].join("|") : null;
  useEffect(() => {
    if (tree) {
      setVariety(varietyFromStored(tree.variety));
      setPlanted({ iso: tree.planted_date, problem: null });
      setGps(null);
      setSubmitted(false);
    }
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/api/manager/trees/${encodeURIComponent(treeId)}`, { method: "PATCH", json: body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.trees });
      queryClient.invalidateQueries({ queryKey: qk.overview });
    },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });

  if (detail.isPending) {
    return <div className="mx-auto max-w-2xl px-4 py-6"><div className="h-40 animate-pulse rounded-lg bg-surface-alt" /></div>;
  }
  if (detail.isError || !detail.data || !tree) {
    return <div className="mx-auto max-w-2xl px-4 py-6"><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></div>;
  }

  const { sets, recentLogs, openAlerts, cases, plans, planTodos, zoneSprays } = detail.data;
  // Each live case's next treatment, with its medicine (farm, Dec 2026: "which medicine?").
  const nextTreat = new Map((detail.data.nextTreats ?? []).map((td) => [td.case_id, td]));
  const treatProducts = taskDefs.data?.find((d) => d.task_type === "problem_treat")
    ?.fields.find((f) => f.type === "product_picker")?.options ?? [];
  // A problem type's name, from the report form's (DB-filled) problem picker options.
  const problemName = (id: string) => {
    const o = taskDefs.data?.find((d) => d.task_def_id === "problem_report_v1")
      ?.fields.find((f) => f.type === "problem_picker")?.options?.find((x) => x.value === id);
    return o ? `${o.icon} ${t(o.label, lang)}` : id;
  };
  const varietyValue = varietyOf(variety);
  const dirty =
    varietyValue !== tree.variety || (planted.iso !== null && planted.iso !== tree.planted_date) || gps !== null;

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    // Never fail silently: invalid fields are highlighted by their own components.
    // A tree with no recorded planting date may stay that way; a half-typed date never saves.
    const plantedOptional = tree!.planted_date === null;
    if (!varietyValue || planted.problem || (!planted.iso && !plantedOptional)) {
      toast.error(tr("fixErrorsFirst"));
      return;
    }
    patch.mutate(
      { variety: varietyValue, ...(planted.iso ? { plantedDate: planted.iso } : {}), ...(gps ? { lat: gps.lat, long: gps.long, accuracy: gps.accuracyMeters } : {}) },
      { onSuccess: () => toast.success(tr("savedToast")) },
    );
  }

  const openSets = sets.filter((s) => s.closed_at === null);
  const closedSets = sets.filter((s) => s.closed_at !== null);

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <Link href="/trees" className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">‹ {tr("back")}</Link>
        {tree.status === "retired" && (
          <span className="rounded-full bg-surface-press px-3 py-1 text-xs font-semibold text-body">{tr("retiredBadge")}</span>
        )}
      </div>

      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="font-mono text-2xl font-bold text-ink">{tree.tree_id}</h1>
            <p className="mt-1 text-sm text-muted">
              {tr("zoneLabel")} {zoneKey(tree.zone, tree.side)} · {tr("rowLabel")} {tree.row_num} · {tr("columnLabel")} {tree.position}
            </p>
          </div>
          <span className="inline-flex items-center gap-1">
            <TreeHealthBadge openAlerts={openAlerts.length} hasTier1Alert={openAlerts.some((a) => a.tier === "tier_1")} className="px-3 py-1" />
            <InfoTip text={tr("help_health")} />
          </span>
        </div>
        <RefreshBar updatedAt={detail.dataUpdatedAt || undefined} fetching={detail.isFetching} onRefresh={() => detail.refetch()} />

        {openAlerts.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
            {openAlerts.map((a) => (
              <Link key={a.alert_id} href="/alerts" className="rounded-full bg-warning-tint px-2 py-1 text-xs font-semibold text-warning-ink">
                🔔 {alertSubtypeLabel(a.subtype, lang)}
              </Link>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => downloadTreeQrLabel(tree.tree_id, tree.qr_code)}
          className="mt-4 h-11 w-full rounded-lg border border-line bg-surface-alt text-sm font-semibold text-body active:bg-surface-press"
        >
          📥 {tr("downloadQr")}
        </button>
      </div>

      {/* Care plans (030) — the post-harvest plan's progress; start or cancel it here. */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5" data-testid="tree-plans">
        <h2 className="mb-3 text-sm font-semibold text-body">🌱 {tr("planSectionTitle")}</h2>
        {plans.length === 0 ? (
          <>
            <p className="mb-3 text-sm text-muted">{tr("planNone")}</p>
            <StartPlanForm treeId={tree.tree_id} />
          </>
        ) : plans.map((p) => (
          <PlanPanel key={p.plan_id} plan={p} todos={planTodos.filter((td) => td.plan_id === p.plan_id)} treeId={tree.tree_id} />
        ))}
      </div>

      {/* Zone sprays (031) whose rows covered this tree. */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5" data-testid="tree-zone-sprays">
        <h2 className="mb-3 text-sm font-semibold text-body">🚿 {tr("zoneSprayOnTree")}</h2>
        {zoneSprays.length === 0 ? (
          <p className="text-sm text-muted">{tr("zoneSprayNoneOnTree")}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {zoneSprays.map((z) => (
              <li key={z.spray_id} className="text-body" data-testid="tree-zone-spray">
                {formatDateTime(z.sprayed_at, lang)} · {z.whole_zone
                  ? tr("zoneSprayWhole", { zone: zoneKey(tree.zone, tree.side) })
                  : tr("zoneSprayRowsLabel", { zone: zoneKey(tree.zone, tree.side), from: z.row_from, to: z.row_to })}
                {sprayKindsOf(z).map((k) => ` · ${sprayKindIcon(k)} ${tr(`sprayKind_${k}` as "sprayKind_hormone")}`).join("")}
                {z.problem_type_id ? ` · ${problemName(z.problem_type_id)}` : ""}
                {` · ${tr("amendedBy", { name: z.worker_name })}`}
                {/* The note is the worker's own words (often Burmese): labelled, on its own line. */}
                {z.note && (
                  <span className="mt-0.5 block text-muted" data-testid="tree-zone-spray-note">
                    📝 {tr("zoneSprayNote")}: “{z.note}”
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Problem cases (024) — live first, then recent closed; each opens its case page. A live
          one shows its next treatment and the medicine it suggests (or that it uses none). */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5" data-testid="tree-problems">
        <h2 className="mb-3 text-sm font-semibold text-body">🩺 {tr("treeProblemsTitle")}</h2>
        {cases.length === 0 ? (
          <p className="text-sm text-muted">{tr("noProblemsOnTree")}</p>
        ) : (
          <ul className="space-y-2">
            {cases.map((c) => (
              <li key={c.case_id}>
                <Link href={`/problems/${c.case_id}`} className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2 active:bg-surface-alt">
                  <span aria-hidden className="text-xl">{c.icon}</span>
                  {/* The badge drops under the name when both don't fit (Burmese dates on a phone). */}
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-[6.5rem] flex-1">
                      <span className="block text-sm font-semibold text-ink" data-testid="tree-problem-name">{t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}</span>
                      <span className="block text-xs text-muted">
                        {tr("problemOpenedOn", { date: formatDate(c.opened_at, lang) })}{c.severity ? ` · ${tr("severityLevel", { n: c.severity })}` : ""}
                      </span>
                    </span>
                    <CaseStatusBadge row={c} />
                  </span>
                </Link>
                {c.status === "open" && nextTreat.has(c.case_id) && <NextTreatment todo={nextTreat.get(c.case_id)!} products={treatProducts} />}
              </li>
            ))}
          </ul>
        )}
      </div>

      <GrowthPanel treeId={tree.tree_id} />

      {/* Sets — bloom → fruit count → harvest, with derived counts */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-3 text-sm font-semibold text-body">{tr("setsTitle")}</h2>
        {sets.length === 0 ? (
          <p className="text-sm text-muted">{tr("noSetsYet")}</p>
        ) : (
          <ul className="space-y-3">
            {[...openSets, ...closedSets].map((s) => <SetCard key={s.set_id} set={s} treeId={tree.tree_id} />)}
          </ul>
        )}
      </div>

      {/* Edit form */}
      <form onSubmit={handleSave} noValidate className="mb-4 space-y-4 rounded-lg border border-line bg-surface p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-body">{tr("editInfoTitle")}</h2>
          <RequiredLegend />
        </div>
        <VarietyField value={variety} onChange={setVariety} />
        <PlantedDateField initial={tree.planted_date} state={planted} onChange={setPlanted} showAllErrors={submitted} optional={tree.planted_date === null} />
        <GpsField
          value={gps}
          onChange={setGps}
          current={tree.location_set_at ? { lat: Number(tree.lat), long: Number(tree.long) } : null}
          buttonLabel={tr("recaptureLocation")}
        />
        {dirty && <p className="text-xs font-semibold text-caution-ink" role="status">● {tr("unsavedChanges")}</p>}
        <button
          type="submit"
          disabled={patch.isPending || !dirty}
          className="h-12 w-full rounded-lg bg-primary text-base font-semibold text-white active:bg-primary-press disabled:bg-surface-press disabled:text-muted"
        >
          {patch.isPending ? tr("submitting") : tr("saveEditsButton")}
        </button>
      </form>

      {/* Recent logs */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-3 text-sm font-semibold text-body">{tr("recentLogsTitle")}</h2>
        {recentLogs.length === 0 ? (
          <p className="text-sm text-muted">{tr("noLogsYet")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {recentLogs.map((log) => (
              <li key={log.log_id}>
                <Link href={`/logs/${log.log_id}`} className="flex min-h-14 items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{taskLabel(log.task_def_id, taskDefs.data, lang)}</p>
                    <p className="text-xs text-muted">{log.worker_name ?? "—"} · {formatDateTime(log.submitted_at, lang)}</p>
                  </div>
                  <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${validationBadgeClass(log.validation_status)}`}>
                    {log.validation_status === "flagged" && log.validation_flags[0]
                      ? flagLabel(log.validation_flags[0], lang)
                      : validationStatusLabel(log.validation_status, lang)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button
        type="button"
        onClick={() => setConfirmRetire(true)}
        disabled={patch.isPending}
        className={`h-12 w-full rounded-lg text-sm font-semibold disabled:opacity-50 ${
          tree.status === "active" ? "border border-warning bg-warning-tint text-warning-ink" : "bg-primary text-white"
        }`}
      >
        {tree.status === "active" ? tr("retireTreeButton") : tr("reactivateTreeButton")}
      </button>

      <ConfirmDialog
        open={confirmRetire}
        title={tree.status === "active" ? tr("retireTreeTitle") : tr("reactivateTreeTitle")}
        message={tr(tree.status === "active" ? "retireTreeMsg" : "reactivateTreeMsg", { id: tree.tree_id })}
        confirmLabel={tree.status === "active" ? tr("retireTreeButton") : tr("reactivateTreeButton")}
        destructive={tree.status === "active"}
        onConfirm={() => {
          setConfirmRetire(false);
          const retiring = tree.status === "active";
          patch.mutate(
            { status: retiring ? "retired" : "active" },
            { onSuccess: () => toast.success(tr(retiring ? "retiredToast" : "reactivatedToast")) },
          );
        }}
        onCancel={() => setConfirmRetire(false)}
      />
    </div>
  );
}

function SetCard({ set, treeId }: { set: SetState; treeId: string }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const toggle = useMutation({
    mutationFn: (failed: boolean) => api(`/api/manager/sets/${set.set_id}`, { method: "PATCH", json: { failed } }),
    onSuccess: (_d, failed) => {
      toast.success(tr(failed ? "setClosedFailedToast" : "setReopenedToast"));
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.overview });
      queryClient.invalidateQueries({ queryKey: qk.trees });
    },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });

  return (
    <li className={`rounded-lg border border-line p-3 ${set.closed_at ? "bg-surface-alt/60" : "bg-surface-alt"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">
          {COLOR_ICON[set.color]} {colorName(set.color, lang)}
          <span className="ml-2 text-xs font-normal text-muted">{tr("setBloomedOn", { date: formatDate(set.bloom_date, lang) })}</span>
        </p>
        <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-body">
          {set.close_reason === "failed" ? tr("closeReason_failed") : tr(`stage_${set.stage}` as Parameters<typeof tr>[0])}
        </span>
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-2 text-center text-xs">
        <Stat label={tr("setFlowers")} value={set.bloom_flowers ?? "—"} />
        <Stat label={tr("setLatestCount")} value={set.latest_fruit_count ?? "—"} />
        <Stat label={tr("setHarvested")} value={set.harvested_total} />
        <Stat label={tr("setRemainingLabel")} value={Math.max(set.remaining, 0)} strong={!set.closed_at} />
      </dl>
      <p className="mt-2 text-xs text-muted">
        {tr("setHarvestWindow", { start: formatDate(set.harvest_window_start, lang), end: formatDate(set.harvest_window_end, lang) })}
      </p>
      {(set.closed_at === null || set.close_reason === "failed") && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            disabled={toggle.isPending}
            onClick={() => (set.closed_at === null ? setConfirming(true) : toggle.mutate(false))}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-body disabled:opacity-50"
          >
            {set.closed_at === null ? tr("closeSetFailed") : `↺ ${tr("reopenSet")}`}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={tr("closeSetFailed")}
        message={tr("closeSetFailedMsg", { color: colorName(set.color, lang) })}
        confirmLabel={tr("closeSetFailed")}
        destructive
        onConfirm={() => { setConfirming(false); toggle.mutate(true); }}
        onCancel={() => setConfirming(false)}
      />
    </li>
  );
}

function Stat({ label, value, strong }: { label: string; value: number | string; strong?: boolean }) {
  return (
    <div className="rounded bg-surface px-1 py-1.5">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={`text-sm font-bold ${strong ? "text-primary-ink" : "text-ink"}`}>{value}</dd>
    </div>
  );
}

/** One open care plan: day, group, progress, every step's state, and a cancel button. */
function PlanPanel({ plan, todos, treeId }: { plan: CarePlanState; todos: CareTodo[]; treeId: string }) {
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api(`/api/manager/plans/${plan.plan_id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(tr("planCancelledToast"));
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.plans });
      queryClient.invalidateQueries({ queryKey: ["work"] });
    },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });
  // Confirm or reject a worker's "gone" on a repeating step (PH-08).
  const review = useMutation({
    mutationFn: (v: { stepId: string; action: "confirm_clear" | "reject_clear" }) =>
      api(`/api/manager/plans/${plan.plan_id}`, { method: "PATCH", json: v }),
    onSuccess: (_d, v) => {
      toast.success(tr(v.action === "confirm_clear" ? "planConfirmedToast" : "planRejectedToast"));
      queryClient.invalidateQueries({ queryKey: qk.tree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.plans });
      queryClient.invalidateQueries({ queryKey: ["work"] });
    },
    onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
  });
  const awaiting = todos.filter((td) => td.awaiting_confirmation);
  return (
    <div data-testid="tree-plan">
      <p className="font-semibold text-ink">{plan.icon} {t({ th: plan.name_th, my: plan.name_my, en: plan.name_en }, lang)}</p>
      <p className="text-xs text-muted">
        {tr("planDayN", { n: Math.max(plan.day_n, 0), total: plan.length_days })} · {tr("planDay0", { date: formatDate(plan.day0, lang) })}
        {" · "}{tr(plan.started_from === "harvest" ? "planFromHarvest" : "planFromManager")}
      </p>
      <p className="mt-1 text-sm text-body">
        {plan.health_group ? tr("planGroup", { g: plan.health_group }) : tr("planNoGroupYet")}
        {" · "}{tr("planProgress", { done: plan.steps_done, total: plan.steps_total })}
        {plan.overdue_count > 0 && <span className="font-semibold text-warning-ink"> · {tr("planOverdueCount", { n: plan.overdue_count })}</span>}
      </p>
      {plan.last_decision === "not_ready" && <p className="mt-1 text-sm text-caution-ink">⏳ {tr("planNotReadyNote")}</p>}
      {awaiting.map((td) => (
        <div key={td.todo_key} className="mt-3 rounded-lg border-2 border-status bg-status-tint p-3" data-testid="plan-awaiting">
          <p className="text-sm font-semibold text-status-ink">
            ⏳ {td.step_id} · {t({ th: td.title_th, my: td.title_my, en: td.title_en }, lang)} — {tr("planAwaitingConfirm")}
          </p>
          {td.last_log_id && (
            <Link href={`/logs/${td.last_log_id}`} className="mt-1 inline-block text-sm font-semibold text-primary-ink underline">
              📷 {tr("planViewPhotos")}
            </Link>
          )}
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={review.isPending} onClick={() => review.mutate({ stepId: td.step_id, action: "confirm_clear" })}
              className="h-11 flex-1 rounded-lg bg-primary text-sm font-semibold text-white active:bg-primary-press disabled:opacity-50">
              ✅ {tr("planConfirmClear")}
            </button>
            <button type="button" disabled={review.isPending} onClick={() => review.mutate({ stepId: td.step_id, action: "reject_clear" })}
              className="h-11 flex-1 rounded-lg border border-line bg-surface text-sm font-semibold text-warning-ink active:bg-surface-alt disabled:opacity-50">
              🔁 {tr("planRejectClear")}
            </button>
          </div>
        </div>
      ))}
      <ul className="mt-3 space-y-1 text-sm">
        {[...todos].sort((a, b) => a.sort_order - b.sort_order).map((td) => (
          <li key={td.todo_key} className={`flex justify-between gap-2 ${td.done ? "text-muted" : td.overdue ? "text-warning-ink" : "text-body"}`}>
            <span>{td.done ? "✓" : td.awaiting_confirmation ? "⏳" : td.overdue ? "⏰" : td.visible ? "●" : "○"} {td.step_id} · {t({ th: td.title_th, my: td.title_my, en: td.title_en }, lang)}{td.staff_only ? " 👷" : ""}</span>
            <span className="flex-shrink-0 text-xs text-muted">{formatDate(td.start_date, lang)}{td.end_date !== td.start_date ? ` – ${formatDate(td.end_date, lang)}` : ""}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setConfirm(true)} disabled={cancel.isPending}
        className="mt-3 h-11 w-full rounded-lg border border-line text-sm font-semibold text-warning-ink active:bg-surface-alt">
        {tr("planCancelButton")}
      </button>
      <ConfirmDialog open={confirm} title={tr("planCancelButton")} message={tr("planCancelConfirm")} confirmLabel={tr("planCancelButton")}
        destructive onConfirm={() => { setConfirm(false); cancel.mutate(); }} onCancel={() => setConfirm(false)} />
    </div>
  );
}

/** A live problem's next treatment on this tree: when, what, and the medicine it suggests. */
function NextTreatment({ todo: td, products }: { todo: CaseTodo; products: TaskFieldOption[] }) {
  const { lang, tr } = useT();
  return (
    <div className="mt-2 space-y-1 px-3" data-testid="tree-next-treat">
      <p className="text-sm text-body">
        <span className="font-semibold text-ink">💊 {tr("nextTreat")}</span> · <DueLabel todo={td} />:{" "}
        {t({ th: td.action_th, my: td.action_my, en: td.action_en }, lang)}
      </p>
      <StepProducts noProduct={td.no_product} productIds={td.suggested_products} options={products} />
    </div>
  );
}
