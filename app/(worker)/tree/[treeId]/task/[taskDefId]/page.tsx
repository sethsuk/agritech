"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t, taskDisplayName } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { colorName, errorMessage, fmt, rejectionMessage } from "@/lib/i18n/labels";
import { dict } from "@/lib/i18n/dictionary";
import { photoUrls } from "@/lib/photoValue";
import { clearShareReport, saveShareReport } from "@/lib/client/shareReport";
import { varietyName } from "@/lib/i18n/varieties";
import { firstMissingRequiredField } from "@/lib/validation/fields";
import { api, ApiError, errorBody } from "@/lib/client/api";
import { qk, useTaskDefs, useWorkerTree } from "@/lib/client/queries";
import { scanFor } from "@/lib/client/scanContext";
import { draftKey, readDraft, removeDraft, writeDraft } from "@/lib/client/drafts";
import { zoneKey } from "@/lib/treeId";
import { WorkerHeader } from "@/components/worker/WorkerHeader";
import { TaskFormRenderer, fieldDomId } from "@/components/worker/TaskFormRenderer";
import { PhotoCapture } from "@/components/worker/PhotoCapture";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RequiredLegend } from "@/components/FormField";
import { ErrorState } from "@/components/QueryState";

interface StartLogResponse {
  logToken: string;
  photoRequired: boolean;
  photoRequirementReason: string;
  /** The step uses no product (040): hide the product picker. */
  hideProduct?: boolean;
}

type GpsState = { status: "reading" } | { status: "ok"; lat: number; long: number; accuracy: number } | { status: "off" };

export default function TaskFormPage() {
  return (
    <Suspense>
      <TaskForm />
    </Suspense>
  );
}

function TaskForm() {
  const { treeId, taskDefId } = useParams<{ treeId: string; taskDefId: string }>();
  // Problem treatment / check: which case, and which plan step (none = an extra one).
  const search = useSearchParams();
  const caseId = search.get("case");
  const stepId = search.get("step");
  // Care-plan step (030): which plan; stepId is then the plan step (e.g. PH-07).
  const planId = search.get("plan");
  // The bloom → harvest guide (041): "I did this" on a stage (+ its ribbon group), or a
  // fruit count / harvest opened from a group's card (the group is preselected).
  const stageId = search.get("stage");
  const setParam = search.get("set");
  const router = useRouter();
  const queryClient = useQueryClient();
  const { lang, tr } = useT();
  const treeQuery = useWorkerTree(treeId);
  const defsQuery = useTaskDefs();
  const baseDef = defsQuery.data?.find((d) => d.task_def_id === taskDefId);

  const [startLog, setStartLog] = useState<StartLogResponse | null>(null);
  // A plan step that uses no product (040; owner, Dec 2026: the picker confused workers on
  // checks and hands-on steps): the form drops its product picker. The step's instructions
  // are shown above the form.
  const taskDef = useMemo(() => baseDef && startLog?.hideProduct
    ? { ...baseDef, fields: baseDef.fields.filter((f) => f.type !== "product_picker") }
    : baseDef, [baseDef, startLog?.hideProduct]);
  const [startError, setStartError] = useState<unknown>(null);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [gps, setGps] = useState<GpsState>({ status: "reading" });
  const submittedRef = useRef(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const key = draftKey(treeId, taskDefId, caseId ?? planId ?? setParam, stepId ?? stageId);
  const stage = stageId ? treeQuery.data?.stages.find((s) => s.stage_id === stageId) ?? null : null;
  const plan = planId ? treeQuery.data?.plans.find((p) => p.plan_id === planId) ?? null : null;
  const planStep = plan ? treeQuery.data?.planTodos.find((td) => td.plan_id === planId && td.step_id === stepId) ?? null : null;
  const pcase = treeQuery.data?.cases.find((c) => c.case_id === caseId) ?? null;
  const step = stepId ? treeQuery.data?.todos.find((td) => td.case_id === caseId && td.step_id === stepId) ?? null : null;
  /** A level-4 (critical) problem is open: the farm stops fertiliser and flowering work. */
  const critical = treeQuery.data?.cases.some((c) => c.severity === 4) ?? false;
  /** Problems open on this tree that I reported — greyed out in the report's picker. Ones
   *  someone else reported stay pickable: my report is added to that case (035). */
  const openProblems = treeQuery.data?.cases.filter((c) => c.reported_by_me).map((c) => c.problem_type_id) ?? [];
  const problemsReportedBy = Object.fromEntries((treeQuery.data?.cases ?? [])
    .filter((c) => !c.reported_by_me).map((c) => [c.problem_type_id, c.reported_by_name ?? ""]));
  /** This form has its own photo fields (problem forms) instead of the generic photo box. */
  const hasPhotoFields = taskDef?.fields.some((f) => f.type === "photo") ?? false;

  const dirty = Object.keys(formData).length > 0 || photoUrl !== null;

  // Restore a draft once on open (lib/client/drafts.ts); afterwards keep it in step with
  // every change. The restored token is held in a ref for openForm below: these effects run
  // in order in the same commit, and the save effect would otherwise see the still-empty
  // form and delete the draft — token included — before openForm could read it.
  const restoredToken = useRef<string | undefined>(undefined);
  const restorePending = useRef(false);
  useEffect(() => {
    const draft = readDraft(key);
    restoredToken.current = draft?.logToken;
    if (draft && (Object.keys(draft.formData).length > 0 || draft.photoUrl)) {
      setFormData(draft.formData);
      setPhotoUrl(draft.photoUrl);
      setDraftRestored(true);
      restorePending.current = true;
    }
  }, [key]);
  useEffect(() => {
    if (submittedRef.current) return;
    if (restorePending.current) {
      if (!dirty) return; // the restored entries haven't reached state yet
      restorePending.current = false;
    }
    if (dirty) writeDraft(key, { formData, photoUrl, logToken: startLog?.logToken ?? restoredToken.current });
    else removeDraft(key);
  }, [key, formData, photoUrl, dirty, startLog]);

  const clearDraft = () => removeDraft(key);

  // --- GPS: watched while the form is open, keeping the MOST ACCURATE fix (a phone's
  // first fix is often ±30 m+ and sharpens over the next seconds). Its ± radius is sent
  // with the log, so the server allows for it instead of flagging "too far". Shown, with
  // a retry, when it fails (it used to fail silently → gps_missing). ---
  const gpsRef = useRef<GpsState>({ status: "reading" });
  const watchId = useRef<number | null>(null);
  const readGps = useCallback(() => {
    if (!navigator.geolocation) { setGps((gpsRef.current = { status: "off" })); return; }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    setGps((gpsRef.current = { status: "reading" }));
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const accuracy = Math.round(pos.coords.accuracy);
        const prev = gpsRef.current;
        if (prev.status === "ok" && prev.accuracy <= accuracy) return; // keep the sharper fix
        setGps((gpsRef.current = { status: "ok", lat: pos.coords.latitude, long: pos.coords.longitude, accuracy }));
      },
      () => { if (gpsRef.current.status !== "ok") setGps((gpsRef.current = { status: "off" })); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }, []);
  useEffect(() => {
    readGps();
    return () => { if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current); };
  }, [readGps]);
  /** At submit: if the first fix hasn't arrived yet, wait a little for it (≤ 10 s). */
  const settledGps = async (): Promise<GpsState> => {
    for (let waited = 0; gpsRef.current.status === "reading" && waited < 10_000; waited += 250) {
      await new Promise((r) => setTimeout(r, 250));
    }
    return gpsRef.current;
  };

  // --- Signed token + photo decision. Re-callable: an expired token is replaced
  // without losing what the worker has entered. ---
  const openForm = useCallback(async (previousToken?: string) => {
    setStartError(null);
    try {
      const qrScannedAt = scanFor(treeId)?.scannedAt ?? new Date().toISOString();
      setStartLog(await api<StartLogResponse>("/api/start-log", {
        method: "POST",
        json: {
          treeId, taskDefId, qrScannedAt, previousToken, caseId: caseId ?? undefined, stepId: stepId ?? undefined, planId: planId ?? undefined,
          stageId: stageId ?? undefined, setId: stageId && setParam ? setParam : undefined,
        },
      }));
    } catch (err) {
      setStartError(err);
    }
  }, [treeId, taskDefId, caseId, stepId, planId, stageId, setParam]);

  // A fruit count / harvest opened from a ribbon group's card: that group is preselected
  // (once, and only if the form has no value yet — a restored draft wins).
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || !setParam || stageId || !baseDef) return;
    const picker = baseDef.fields.find((f) => f.type === "set_picker");
    if (!picker) return;
    preselected.current = true;
    setFormData((prev) => (prev[picker.field_id] === undefined ? { ...prev, [picker.field_id]: setParam } : prev));
  }, [setParam, stageId, baseDef]);
  // On open, renew a restored draft's token rather than starting a new form.
  useEffect(() => { openForm(restoredToken.current); }, [openForm, key]);

  // --- Unsaved-input protection for reload / closing the tab. ---
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (!submittedRef.current) e.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const goToTree = (saved = false) => router.replace(`/tree/${treeId}${saved ? "?saved=1" : ""}`);

  function handleBack() {
    if (dirty) setConfirmExit(true);
    else goToTree();
  }

  function showFieldError(field: string, message: string) {
    setFieldError({ field, message });
    requestAnimationFrame(() =>
      document.getElementById(fieldDomId(field))?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!startLog || !taskDef) return;
    setFieldError(null);

    const missing = firstMissingRequiredField(formData, taskDef.fields);
    if (missing) {
      showFieldError(missing.field_id, tr("rej_field_required", { field: t(missing.label, lang) }));
      return;
    }
    if (startLog.photoRequired && !photoUrl) {
      toast.error(tr("err_photo_required"));
      return;
    }

    setSubmitting(true);
    const fix = await settledGps();
    try {
      const data = await api<{ validationFlags: string[]; mergedProblems?: string[] }>("/api/submit-log", {
        method: "POST",
        json: {
          logToken: startLog.logToken,
          // Only a scan of THIS tree counts; otherwise the bare ID → a reviewable manual entry.
          // No scan (opened from a to-do on /today, or the tree page directly): null — not
          // flagged (owner's ruling, Dec 2026). A typed tree ID on the scan page is still
          // "manual entry", since it comes through the scan context.
          qrValue: scanFor(treeId)?.qrValue ?? null,
          gpsLat: fix.status === "ok" ? fix.lat : null,
          gpsLong: fix.status === "ok" ? fix.long : null,
          gpsAccuracy: fix.status === "ok" ? fix.accuracy : null,
          formData,
          photoUrl,
          notesText: null,
        },
      });
      submittedRef.current = true;
      clearDraft();
      // Only this save's report may be offered for LINE: any other save drops an unshared old one.
      if (taskDef.task_type === "problem_report") rememberReportForShare();
      else clearShareReport();
      if (data.validationFlags?.length) toast.success(tr("submitFlagged"));
      // Added to a problem someone else had already reported (035): say so, by name.
      if (data.mergedProblems?.length) {
        const picker = taskDef.fields.find((f) => f.type === "problem_picker");
        const names = data.mergedProblems.map((v) => {
          const o = picker?.options?.find((x) => x.value === v);
          const who = problemsReportedBy[v];
          return `${o ? t(o.label, lang) : v}${who ? ` (${tr("reportedByName", { name: who })})` : ""}`;
        });
        toast.success(tr("reportMergedToast", { problems: names.join(", ") }), { duration: 8000 });
      }
      queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      queryClient.invalidateQueries({ queryKey: qk.myLogs });
      queryClient.invalidateQueries({ queryKey: qk.today });
      // replace, not push: Back from the tree screen shouldn't reopen a submitted form.
      // ?saved=1 shows the "saved — scan the next tree" banner there.
      goToTree(true);
    } catch (err) {
      const body = errorBody(err);
      if (body.error === "submission_rejected" && typeof body.field === "string") {
        showFieldError(body.field, rejectionMessage(body as never, taskDef.fields, lang));
      } else if (body.error === "token_expired") {
        await openForm(startLog.logToken); // renewed token, same timings; entries are kept
        toast.error(tr("err_token_expired"), { duration: 8000 });
      } else if (["plan_not_open", "step_already_done", "step_staff_only"].includes(body.error)) {
        // The plan closed, someone else logged this step, or it's a supervisor's step.
        toast.error(errorMessage(body, lang), { duration: 6000 });
        queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      } else if (["bloom_already_recorded", "no_bloom_recorded", "invalid_stage"].includes(body.error)) {
        // The season changed meanwhile (someone else recorded it): back to the tree's guide.
        toast.error(errorMessage(body, lang), { duration: 6000 });
        queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      } else if (body.error === "empty_ribbons") {
        showFieldError("ribbon_counts", errorMessage(body, lang));
      } else if (body.error === "case_not_open") {
        // Closed or retracted meanwhile: nothing to log against any more.
        toast.error(errorMessage(body, lang), { duration: 6000 });
        queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      } else if (["ribbon_in_use", "set_not_open", "fruit_count_exceeds_remaining", "empty_harvest", "problem_already_open", "problem_already_reported"].includes(body.error)) {
        const field = body.error === "ribbon_in_use" ? (taskDef.task_type === "ribbon_tag" ? "ribbon_counts" : "color")
          : body.error === "fruit_count_exceeds_remaining" ? "fruit_count"
          : body.error === "empty_harvest" ? "grade_counts"
          : body.error === "problem_already_open" || body.error === "problem_already_reported" ? "problem_type" : "set_id";
        showFieldError(field, errorMessage(body, lang));
        if (body.error === "set_not_open" || body.error === "problem_already_reported") queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
      } else {
        toast.error(errorMessage(body, lang), { duration: 6000 });
      }
    } finally {
      setSubmitting(false);
    }
  }

  /** A report's photos + a short Thai message, for the "send to LINE" button on the tree page. */
  function rememberReportForShare() {
    if (!taskDef) return;
    const picker = taskDef.fields.find((f) => f.type === "problem_picker");
    const picks = photoUrls(picker ? formData[picker.field_id] : undefined); // string | string[] → list
    const names = picks.map((v) => {
      const o = picker?.options?.find((x) => x.value === v);
      return o ? t(o.label, "th") : v;
    });
    const photos = taskDef.fields.filter((f) => f.type === "photo").flatMap((f) => photoUrls(formData[f.field_id]));
    const lines = [fmt(t(dict.shareReportText, "th"), { tree: treeId, problems: names.join(", "), severity: String(formData.severity ?? "—") })];
    if (typeof formData.note === "string" && formData.note.trim()) lines.push(formData.note.trim());
    saveShareReport({ treeId, text: lines.join("\n"), photos });
  }

  // --- Render ---

  const loadError = treeQuery.error ?? defsQuery.error ?? startError ?? (defsQuery.data && !taskDef ? new ApiError(404, { error: "task_not_found" }) : null);
  if (loadError) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title={tr("formLoadError")} onBack={() => goToTree()} hideLogout />
        <main className="mx-auto w-full max-w-md px-4 py-6">
          <ErrorState error={loadError} onRetry={() => { treeQuery.refetch(); defsQuery.refetch(); openForm(startLog?.logToken); }} />
        </main>
      </div>
    );
  }

  const tree = treeQuery.data?.tree;
  if (!tree || !taskDef || !startLog) {
    return (
      <div className="flex min-h-dvh flex-col">
        <WorkerHeader variant="back" title="…" onBack={() => goToTree()} hideLogout />
        <main className="mx-auto w-full max-w-md px-4 py-6" aria-busy>
          <div className="space-y-4">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />)}</div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {/* No logout on the form: it sat one mis-tap away and discarded the entries. */}
      <WorkerHeader variant="back" title={taskDisplayName(taskDef, lang)} onBack={handleBack} hideLogout />

      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-4 pb-36">
        <p className="mb-2 flex items-center gap-2 text-lg text-muted">
          <span aria-hidden className="text-xl">{taskDef.icon ?? "📋"}</span>
          {tree.tree_id} · {zoneKey(tree.zone, tree.side)} · {varietyName(tree.variety, lang)}
        </p>

        <GpsChip gps={gps} onRetry={readGps} />

        {critical && taskDef.task_type === "fertilizer" && (
          <p role="alert" className="mb-4 rounded-lg border-2 border-warning bg-warning-tint p-3 text-base font-semibold text-warning-ink">
            ⛔ {tr("criticalNoFertiliser")}
          </p>
        )}

        {pcase && (
          // What this treatment / check is for — the step's instruction and its draft status.
          <div className="mb-4 rounded-lg border border-line bg-surface p-4">
            <p className="flex items-center gap-2 text-lg font-bold text-ink">
              <span aria-hidden>{pcase.icon}</span>{t({ th: pcase.name_th, my: pcase.name_my, en: pcase.name_en }, lang)}
            </p>
            {step ? (
              <>
                <p className="mt-1 text-base text-body">{t({ th: step.action_th, my: step.action_my, en: step.action_en }, lang)}</p>
                {!step.confirmed && <p className="mt-2 text-sm text-caution-ink">📝 {tr("stepDraftNote")}</p>}
              </>
            ) : (
              <p className="mt-1 text-base text-muted">{tr("extraVisitNote")}</p>
            )}
          </div>
        )}

        {plan && planStep && (
          // Which plan step this is: the farm's task id, title, what to do and its caution.
          <div className="mb-4 rounded-lg border border-line bg-surface p-4" data-testid="plan-step-header">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted">
              <span aria-hidden>{plan.icon}</span>{t({ th: plan.name_th, my: plan.name_my, en: plan.name_en }, lang)}
              {" · "}{tr("planDayN", { n: Math.max(plan.day_n, 0), total: plan.length_days })}
            </p>
            <p className="mt-1 text-lg font-bold text-ink">
              {planStep.step_id} · {t({ th: planStep.title_th, my: planStep.title_my, en: planStep.title_en }, lang)}
            </p>
            <p className="mt-1 text-base text-body">{t({ th: planStep.detail_th, my: planStep.detail_my, en: planStep.detail_en }, lang)}</p>
            {planStep.note_th && (
              <p className="mt-2 text-sm text-caution-ink">
                ⚠️ {tr("planStepNote")}: {t({ th: planStep.note_th, my: planStep.note_my ?? planStep.note_th, en: planStep.note_en ?? planStep.note_th }, lang)}
              </p>
            )}
          </div>
        )}

        {stage && (
          // "I did this" on a growth stage (041): which stage, and what it asked for.
          <div className="mb-4 rounded-lg border border-line bg-surface p-4" data-testid="stage-header">
            <p className="text-lg font-bold text-ink">
              <span aria-hidden>{stage.icon}</span> {t({ th: stage.name_th, my: stage.name_my, en: stage.name_en }, lang)}
              {setParam && (() => {
                const g = treeQuery.data?.sets.find((x) => x.set_id === setParam);
                return g ? ` · ${colorName(g.color, lang)}` : "";
              })()}
            </p>
            <p className="mt-1 text-base text-body">{t({ th: stage.todo_th, my: stage.todo_my, en: stage.todo_en }, lang)}</p>
            {!stage.confirmed && <p className="mt-2 text-sm text-caution-ink">📝 {tr("stepDraftNote")}</p>}
          </div>
        )}

        {draftRestored && (
          <div role="status" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-status bg-status-tint p-3 text-sm text-status-ink">
            <span>↺ {tr("draftRestored")}</span>
            <button
              type="button"
              onClick={() => { setFormData({}); setPhotoUrl(null); setDraftRestored(false); clearDraft(); }}
              className="min-h-11 flex-shrink-0 rounded-lg border border-line bg-surface px-3 font-semibold text-body"
            >
              {tr("discardDraft")}
            </button>
          </div>
        )}

        <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
          <RequiredLegend />
          <TaskFormRenderer
            fields={taskDef.fields}
            formData={formData}
            openSets={treeQuery.data?.sets ?? []}
            suggestedProducts={step?.suggested_products ?? stage?.suggested_products}
            disabledProblems={openProblems}
            problemsReportedBy={problemsReportedBy}
            errorField={fieldError?.field}
            errorMessage={fieldError?.message}
            onChange={(field, value) => {
              setFormData((prev) => {
                const next = { ...prev, [field]: value };
                if (value === undefined) delete next[field]; // cleared — not "filled in"
                return next;
              });
              if (fieldError?.field === field) setFieldError(null);
            }}
          />

          {!hasPhotoFields && <div className={`rounded-lg p-4 ${startLog.photoRequired ? "bg-caution-tint" : "bg-surface-alt"}`}>
            <p className={`mb-3 text-lg font-semibold ${startLog.photoRequired ? "text-caution-ink" : "text-body"}`}>
              📸 {startLog.photoRequired
                ? (startLog.photoRequirementReason === "random_audit" ? tr("photoAuditNotice") : tr("photoRequiredNotice"))
                : tr("photoOptionalNotice")}
            </p>
            <PhotoCapture photoUrl={photoUrl} onChange={setPhotoUrl} />
          </div>}

          <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
            <div className="mx-auto max-w-md">
              <button
                type="submit"
                disabled={submitting}
                className="h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white transition active:bg-primary-press disabled:bg-surface-press"
              >
                {submitting ? tr("submitting") : tr("submitButton")}
              </button>
            </div>
          </div>
        </form>
      </main>

      <ConfirmDialog
        open={confirmExit}
        title={tr("exitFormTitle")}
        message={tr("exitFormUnsaved")}
        // Farm report (Dec 2026): workers pressed Back when done and found no way to save —
        // so saving is the first choice here; after it, the tree page offers "scan next tree".
        confirmLabel={tr("exitFormSave")}
        onConfirm={() => { setConfirmExit(false); submitForm(formRef.current); }}
        altLabel={tr("exitFormDiscard")}
        altDestructive
        onAlt={() => { setConfirmExit(false); submittedRef.current = true; clearDraft(); goToTree(); }}
        onCancel={() => setConfirmExit(false)}
      />
    </div>
  );
}

function GpsChip({ gps, onRetry }: { gps: GpsState; onRetry: () => void }) {
  const { tr } = useT();
  if (gps.status === "ok") {
    return (
      <p role="status" className="mb-4 inline-flex items-center gap-2 rounded-full bg-primary-tint px-3 py-1.5 text-sm font-semibold text-primary-ink">
        📍 {tr("gpsFound", { m: gps.accuracy })}
      </p>
    );
  }
  if (gps.status === "reading") {
    return <p role="status" className="mb-4 inline-flex items-center gap-2 rounded-full bg-surface-alt px-3 py-1.5 text-sm text-muted">📍 {tr("readingLocation")}</p>;
  }
  return (
    <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-caution bg-caution-tint p-3 text-sm text-caution-ink">
      <span>📍 {tr("gpsOffWarning")}</span>
      <button type="button" onClick={onRetry} className="min-h-11 flex-shrink-0 rounded-lg bg-surface px-3 font-semibold text-body border border-line">
        {tr("retryButton")}
      </button>
    </div>
  );
}

/** form.requestSubmit() runs validation + onSubmit; iOS Safari < 16 lacks it, so fall back to a
 *  submit event (the handler does its own checks, so nothing is skipped). */
function submitForm(form: HTMLFormElement | null) {
  if (!form) return;
  if (typeof form.requestSubmit === "function") form.requestSubmit();
  else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
}
