"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage, flagLabel, taskLabel, validationStatusLabel } from "@/lib/i18n/labels";
import { useTaskDefs, useWorkerDetail, useWorkers, qk } from "@/lib/client/queries";
import { useStaffViewer } from "@/components/manager/StaffContext";
import { isAccountAdmin } from "@/lib/auth/hierarchy";
import { personName } from "@/lib/personName";
import { api, errorBody } from "@/lib/client/api";
import { LANGUAGES } from "@/lib/client/languages";
import { formatAvgCompletion, formatFlagRate } from "@/lib/derived/reliability";
import { formatDateTime } from "@/lib/time";
import { TRUST_TIER, validationBadgeClass } from "@/lib/ui/badges";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FormField } from "@/components/FormField";
import { InfoTip } from "@/components/InfoTip";
import { ErrorState } from "@/components/QueryState";
import type { WorkerLanguage, WorkerTrustTier } from "@/types/database";

type Patch = Partial<{ displayName: string; displayNameEn: string; language: WorkerLanguage; active: boolean; trustTier: WorkerTrustTier; pin: string; supervisorId: string | null }>;

export default function ManagerWorkerDetailPage() {
  const { workerId } = useParams<{ workerId: string }>();
  const { lang, tr } = useT();
  const queryClient = useQueryClient();
  const detail = useWorkerDetail(workerId);
  const taskDefs = useTaskDefs();
  const viewer = useStaffViewer();
  // The teams to pick from: active supervisors (they have a workers row too, 027).
  const workers = useWorkers();
  const supervisors = (workers.data ?? []).filter((w) => w.users?.role === "manager" && w.active);

  const [displayName, setDisplayName] = useState("");
  const [displayNameEn, setDisplayNameEn] = useState("");
  const [language, setLanguage] = useState<WorkerLanguage>("my");
  const [pin, setPin] = useState("");
  const [confirmToggle, setConfirmToggle] = useState(false);

  useEffect(() => {
    if (detail.data) {
      setDisplayName(detail.data.worker.users?.display_name ?? "");
      setDisplayNameEn(detail.data.worker.users?.display_name_en ?? "");
      setLanguage(detail.data.worker.language);
    }
  }, [detail.data]);

  const patch = useMutation({
    mutationFn: (body: Patch) => api(`/api/manager/workers/${workerId}`, { method: "PATCH", json: body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.worker(workerId) });
      queryClient.invalidateQueries({ queryKey: qk.workers });
    },
  });

  const run = (body: Patch, successKey: Parameters<typeof tr>[0]) =>
    patch.mutate(body, {
      onSuccess: () => toast.success(tr(successKey)),
      onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
    });

  if (detail.isPending) {
    return <div className="mx-auto max-w-2xl px-4 py-6"><div className="h-40 animate-pulse rounded-lg bg-surface-alt" /></div>;
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-6">
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
      </div>
    );
  }

  const { worker, recentLogs, reliability, timeliness, problemLoad } = detail.data;
  const name = worker.users?.display_name ?? "—";
  const nameEn = worker.users?.display_name_en ?? "";
  const tier = TRUST_TIER[worker.trust_tier];
  const pinValid = /^\d{4,6}$/.test(pin);
  const dirty = displayName.trim() !== name || displayNameEn.trim() !== nameEn || language !== worker.language;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <Link href={worker.active ? "/workers" : "/workers?inactive=1"} className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">
          ‹ {tr("back")}
        </Link>
        {!worker.active && (
          <span className="rounded-full bg-surface-press px-3 py-1 text-xs font-semibold text-body">{tr("inactiveBadge")}</span>
        )}
      </div>

      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-2xl font-bold text-ink">{name}</h1>
          {nameEn && nameEn !== name && <p className="text-base text-muted" lang="en">{nameEn}</p>}
          {tier && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tier.className}`}>{tr(tier.key)}</span>}
        </div>

        <div className="mt-3 border-t border-line pt-3">
          {reliability.allTime.logsTotal === 0 ? (
            <p className="text-xs text-muted">{tr("noDataYet")}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: tr("reliabilityRecent"), w: reliability.recent },
                { label: tr("reliabilityAllTime"), w: reliability.allTime },
              ].map(({ label, w }) => (
                <div key={label} className="rounded-lg bg-surface-alt p-3">
                  <p className="text-xs font-semibold text-muted">{label}</p>
                  <dl className="mt-1.5 space-y-1.5 text-xs text-muted">
                    <div className="flex items-center justify-between gap-2">
                      <dt>{tr("totalLogsPrefix")}</dt>
                      <dd className="font-semibold text-ink">{w.logsTotal}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="inline-flex items-center gap-1">{tr("flagRatePrefix")} <InfoTip text={tr("help_flagRate")} /></dt>
                      <dd className="font-semibold text-ink">{formatFlagRate(w)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="inline-flex items-center gap-1">{tr("avgPrefix")} <InfoTip text={tr("help_avgTime")} /></dt>
                      <dd className="font-semibold text-ink">
                        {formatAvgCompletion(w) === "—" ? "—" : `${formatAvgCompletion(w)} ${tr("secondsUnit")}`}
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          )}
          {reliability.lastLogAt && (
            <p className="mt-2 text-xs text-muted">{tr("lastLogLabel")}: {formatDateTime(reliability.lastLogAt, lang)}</p>
          )}
        </div>

        {/* Problem plan steps done on time (025) — the owner's "did they treat when they should?" */}
        <div className="mt-3 border-t border-line pt-3" data-testid="worker-timeliness">
          <p className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-muted">🩺 {tr("timelinessTitle")} <InfoTip text={tr("help_timeliness")} /></p>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: tr("timelinessOnTime"), value: timeliness.on_time, color: "text-primary-ink" },
              { label: tr("timelinessLate"), value: timeliness.late, color: "text-caution-ink" },
              { label: tr("timelinessAssignedOverdue"), value: timeliness.assigned_overdue, color: "text-warning-ink" },
            ].map(({ label, value, color }) => (
              <div key={label} className="rounded-lg bg-surface-alt p-2">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className={`text-xl font-bold ${color}`}>{value}</dd>
              </div>
            ))}
          </dl>
          {/* The problems assigned to them (036/037) — the list filtered to this worker. */}
          <Link href={`/problems?worker=${worker.worker_id}`} data-testid="worker-problems-link"
            className={`mt-3 flex min-h-11 items-center justify-between rounded-lg border border-line px-3 text-sm font-semibold active:bg-surface-alt ${problemLoad.overdue > 0 ? "text-warning-ink" : "text-primary-ink"}`}>
            <span>{tr("workerProblemLoad", { n: problemLoad.assigned, m: problemLoad.overdue })}</span><span aria-hidden>→</span>
          </Link>
        </div>
      </div>

      {/* Team (owners and admins; a supervisor's list is only their own team anyway) */}
      {isAccountAdmin(viewer?.role) && worker.users?.role === "worker" && (
        <div className="mb-4 rounded-lg border border-line bg-surface p-5">
          <label htmlFor="worker-team" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-body">
            👥 {tr("teamLabel")} <InfoTip text={tr("help_team")} />
          </label>
          <select id="worker-team" data-testid="worker-team-select" value={worker.supervisor_id ?? ""} disabled={patch.isPending}
            onChange={(e) => run({ supervisorId: e.target.value || null }, "savedToast")}
            className="h-12 w-full rounded-lg border border-line bg-surface px-3 text-base disabled:opacity-50">
            <option value="">{tr("noTeam")}</option>
            {supervisors.map((s) => <option key={s.worker_id} value={s.worker_id}>{tr("teamOf", { name: personName(s.users) })}</option>)}
          </select>
        </div>
      )}

      {/* Trust tier */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <h2 className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-body">
          {tr("trustTierLabel")} <InfoTip text={tr("help_trustTier")} />
        </h2>
        <div className="flex gap-2" role="group" aria-label={tr("trustTierLabel")}>
          {(["trusted", "standard", "audit"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={worker.trust_tier === t}
              disabled={patch.isPending}
              onClick={() => t !== worker.trust_tier && run({ trustTier: t }, "trustTierUpdatedToast")}
              className={`h-12 flex-1 rounded-lg text-sm font-semibold disabled:opacity-50 ${
                worker.trust_tier === t ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"
              }`}
            >
              {worker.trust_tier === t && "✓ "}{tr(TRUST_TIER[t].key)}
            </button>
          ))}
        </div>
      </div>

      {/* Edit form */}
      <form
        onSubmit={(e) => { e.preventDefault(); if (displayName.trim()) run({ displayName: displayName.trim(), displayNameEn: displayNameEn.trim(), language }, "savedToast"); }}
        className="mb-4 space-y-4 rounded-lg border border-line bg-surface p-5"
      >
        <h2 className="text-sm font-semibold text-body">{tr("editInfoTitle")}</h2>
        <FormField htmlFor="worker-name" label={tr("colName")} required>
          <input
            id="worker-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            className="h-12 w-full rounded-lg border border-line px-4 text-base focus:border-primary focus:outline-none"
          />
        </FormField>
        <FormField htmlFor="worker-name-en" label={tr("nameEnLabel")} hint={tr("nameEnHint")}>
          <input
            id="worker-name-en"
            type="text"
            lang="en"
            autoCapitalize="words"
            value={displayNameEn}
            onChange={(e) => setDisplayNameEn(e.target.value)}
            className="h-12 w-full rounded-lg border border-line px-4 text-base focus:border-primary focus:outline-none"
          />
        </FormField>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-ink">{tr("languageFieldLabel")}</p>
          <div className="flex gap-2" role="group" aria-label={tr("languageFieldLabel")}>
            {LANGUAGES.map((l) => (
              <button
                key={l.value}
                type="button"
                aria-pressed={language === l.value}
                onClick={() => setLanguage(l.value)}
                className={`h-12 flex-1 rounded-lg text-sm font-semibold ${
                  language === l.value ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="submit"
          disabled={patch.isPending || !displayName.trim() || !dirty}
          className="h-12 w-full rounded-lg bg-primary text-base font-semibold text-white active:bg-primary-press disabled:bg-surface-press disabled:text-muted"
        >
          {patch.isPending ? tr("submitting") : tr("saveEditsButton")}
        </button>
      </form>

      {/* Reset PIN — PINs are stored hashed, so a forgotten one can only be replaced. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!pinValid) return;
          patch.mutate({ pin }, {
            onSuccess: () => { toast.success(tr("pinResetToast")); setPin(""); },
            onError: (err) => toast.error(errorMessage(errorBody(err), lang)),
          });
        }}
        className="mb-4 space-y-3 rounded-lg border border-line bg-surface p-5"
      >
        <FormField
          htmlFor="worker-pin"
          label={tr("newPinLabel")}
          required
          hint={tr("minPasswordHint")}
          error={pin && !pinValid ? tr("err_weak_pin") : undefined}
        >
          <input
            id="worker-pin"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            className="h-12 w-full rounded-lg border border-line px-4 font-mono text-lg tracking-widest focus:border-primary focus:outline-none"
          />
        </FormField>
        <button
          type="submit"
          disabled={!pinValid || patch.isPending}
          className="h-12 w-full rounded-lg border border-line bg-surface-alt text-sm font-semibold text-body disabled:opacity-50"
        >
          {tr("resetPinButton")}
        </button>
      </form>

      {/* Recent logs */}
      <div className="mb-4 rounded-lg border border-line bg-surface p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-body">{tr("recentLogsTitle")}</h2>
          <Link href={`/logs?worker=${workerId}`} className="inline-flex min-h-11 items-center text-sm text-primary-ink hover:underline sm:min-h-0">
            {tr("viewAll")} →
          </Link>
        </div>
        {recentLogs.length === 0 ? (
          <p className="text-sm text-muted">{tr("noLogsYet")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {recentLogs.map((log) => (
              <li key={log.log_id}>
                <Link href={`/logs/${log.log_id}`} className="flex min-h-14 items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{taskLabel(log.task_def_id, taskDefs.data, lang)}</p>
                    <p className="text-xs text-muted">{log.tree_id} · {formatDateTime(log.submitted_at, lang)}</p>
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

      {/* Deactivating is rare and serious: tucked into a closed section (owner, Dec 2026).
          Reactivating a deactivated worker stays one tap. */}
      {worker.active ? (
        <details data-testid="worker-more-options" className="rounded-lg border border-line bg-surface">
          <summary className="flex min-h-12 cursor-pointer items-center px-5 text-sm font-semibold text-muted">
            ⚙️ {tr("moreOptions")}
          </summary>
          <div className="border-t border-line p-5">
            <button type="button" onClick={() => setConfirmToggle(true)} disabled={patch.isPending}
              className="h-12 w-full rounded-lg border border-warning bg-warning-tint text-sm font-semibold text-warning-ink disabled:opacity-50">
              {tr("deactivateWorkerButton")}
            </button>
          </div>
        </details>
      ) : (
        <button type="button" onClick={() => setConfirmToggle(true)} disabled={patch.isPending}
          className="h-12 w-full rounded-lg bg-primary text-sm font-semibold text-white disabled:opacity-50">
          {tr("reactivateWorkerButton")}
        </button>
      )}

      <ConfirmDialog
        open={confirmToggle}
        title={worker.active ? tr("deactivateWorkerTitle") : tr("reactivateWorkerTitle")}
        message={tr(worker.active ? "deactivateWorkerMsg" : "reactivateWorkerMsg", { name })}
        confirmLabel={worker.active ? tr("deactivateWorkerButton") : tr("reactivateWorkerButton")}
        destructive={worker.active}
        onConfirm={() => {
          setConfirmToggle(false);
          run({ active: !worker.active }, worker.active ? "deactivatedWorkerToast" : "reactivatedWorkerToast");
        }}
        onCancel={() => setConfirmToggle(false)}
      />
    </div>
  );
}
