"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage, rejectionMessage } from "@/lib/i18n/labels";
import { varietyName } from "@/lib/i18n/varieties";
import { actionableTodos } from "@/lib/derived/todos";
import { firstMissingRequiredField } from "@/lib/validation/fields";
import { api, ApiError, errorBody } from "@/lib/client/api";
import { invalidateTreeLog, qk, useTaskDefs, useWorkerTree, type WorkerTree } from "@/lib/client/queries";
import { scanFor } from "@/lib/client/scanContext";
import { clearShareReport } from "@/lib/client/shareReport";
import { draftKey, readDraft, removeDraft, writeDraft } from "@/lib/client/drafts";
import { submitForm } from "@/lib/client/submitForm";
import { useGpsFix } from "@/lib/client/useGpsFix";
import { usePhotoUploads } from "@/lib/client/usePhotoUploads";
import { zoneKey } from "@/lib/treeId";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RequiredLegend, RequiredMark } from "@/components/FormField";
import { ErrorState } from "@/components/QueryState";
import { DueLabel } from "@/components/worker/CaseTodoLink";
import { GpsChip } from "@/components/worker/GpsChip";
import { ProductPicker } from "@/components/worker/ProductPicker";
import { SelectedCheck } from "@/components/worker/SelectedCheck";
import { TaskFormRenderer, fieldDomId } from "@/components/worker/TaskFormRenderer";
import { WorkerHeader } from "@/components/worker/WorkerHeader";

/** Ticked treatments: to-do key → the products used for it. */
type Picks = Record<string, string[]>;
/** Where the drafts keep the ticks, next to the form's own fields. */
const PICKS = "__treatments";
const PICK_FIELD = "treatments";

/**
 * Every treatment due on one tree, on one form (045; farm usage, Dec 2026: 53 untreated problems
 * on 19 trees, each asking again for the same people and photo). Tick what was done and pick
 * each one's product; the people, photo and note are filled in once. Saved as one ordinary
 * treatment per problem, all or nothing.
 */
export default function TreatTreePage() {
  const { treeId } = useParams<{ treeId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { lang, tr } = useT();
  const treeQuery = useWorkerTree(treeId);
  const defsQuery = useTaskDefs();
  const { gps, readGps, settledGps } = useGpsFix();
  const { uploading, onUpload } = usePhotoUploads();

  const taskDef = defsQuery.data?.find((d) => d.task_type === "problem_treat" && d.active);
  const defId = taskDef?.task_def_id;
  const productField = taskDef?.fields.find((f) => f.type === "product_picker");
  /** The form's other fields — asked once for the whole visit. */
  const sharedFields = useMemo(() => taskDef?.fields.filter((f) => f.type !== "product_picker") ?? [], [taskDef]);
  // Due treatments, problem by problem in the tree page's order.
  const due = useMemo(() => {
    const todos = actionableTodos(treeQuery.data?.todos ?? []).filter((td) => td.kind === "treat" && td.step_id);
    return (treeQuery.data?.cases ?? []).flatMap((c) => todos.filter((td) => td.case_id === c.case_id));
  }, [treeQuery.data]);

  const [picks, setPicks] = useState<Picks>({});
  const [shared, setShared] = useState<Record<string, unknown>>({});
  const [logToken, setLogToken] = useState<string | null>(null);
  const [startError, setStartError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  /** The field, treatment (to-do key) or "treatments" (nothing ticked) to point at. */
  const [error, setError] = useState<{ at: string; message: string } | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const leaving = useRef(false);

  // A treatment someone else recorded meanwhile leaves the list, and its tick with it.
  const chosen = due.filter((td) => picks[td.todo_key]);
  // "Who did it" ticks the recorder by itself, so on its own it isn't an entry to protect.
  const dirty = Object.keys(picks).length > 0 || Object.keys(shared).some((k) => k !== "doers");

  // --- Draft: read once on open, then kept in step with every change (lib/client/drafts.ts). ---
  const key = draftKey(treeId, "treat-tree", null, null);
  const [draftToken, setDraftToken] = useState<{ token?: string } | null>(null); // null = not read yet
  useEffect(() => {
    const draft = readDraft(key);
    if (draft) {
      const { [PICKS]: saved, ...fields } = draft.formData;
      setPicks((saved as Picks | undefined) ?? {});
      setShared(fields);
      setDraftRestored(true);
    }
    setDraftToken({ token: draft?.logToken });
  }, [key]);
  useEffect(() => {
    if (!draftToken || leaving.current) return;
    if (dirty) writeDraft(key, { formData: { ...shared, [PICKS]: picks }, photoUrl: null, logToken: logToken ?? draftToken.token });
    else removeDraft(key);
  }, [key, draftToken, dirty, shared, picks, logToken]);

  // --- Signed token; an expired one is renewed without losing the entries. ---
  const openForm = useCallback(async (previousToken?: string) => {
    if (!defId) return;
    setStartError(null);
    try {
      const { logToken: token } = await api<{ logToken: string }>("/api/start-log", {
        method: "POST",
        json: { treeId, taskDefId: defId, wholeTree: true, previousToken, qrScannedAt: scanFor(treeId)?.scannedAt ?? new Date().toISOString() },
      });
      setLogToken(token);
    } catch (err) {
      setStartError(err);
    }
  }, [treeId, defId]);
  useEffect(() => { if (draftToken) openForm(draftToken.token); }, [draftToken, openForm]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (!leaving.current) e.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const goToTree = (saved = false) => router.replace(`/tree/${treeId}${saved ? "?saved=1" : ""}`);
  const leave = () => { leaving.current = true; removeDraft(key); };

  function pointAt(at: string, message: string) {
    setError({ at, message });
    requestAnimationFrame(() => document.getElementById(fieldDomId(at))?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  function setPick(todoKey: string, products: string[] | null) {
    setPicks((prev) => {
      const next = { ...prev };
      if (products) next[todoKey] = products;
      else delete next[todoKey];
      return next;
    });
    if (error?.at === todoKey || error?.at === PICK_FIELD) setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!logToken || !taskDef || submitting) return;
    // The button is off meanwhile, but the Back dialog's "Save" submits without it.
    if (uploading) { toast.error(tr("photoWaitThenSave")); return; }
    setError(null);

    if (chosen.length === 0) { pointAt(PICK_FIELD, tr("treatTreePickOne")); return; }
    const noProduct = productField && chosen.find((td) => !td.no_product && picks[td.todo_key].length === 0);
    if (noProduct) { pointAt(noProduct.todo_key, tr("rej_field_required", { field: t(productField.label, lang) })); return; }
    const missing = firstMissingRequiredField(shared, sharedFields);
    if (missing) { pointAt(missing.field_id, tr("rej_field_required", { field: t(missing.label, lang) })); return; }

    setSubmitting(true);
    try {
      const fix = await settledGps();
      const data = await api<{ validationFlags: string[] }>("/api/submit-treatments", {
        method: "POST",
        json: {
          logToken, ...fix,
          // Only a scan of THIS tree counts; opened without one = null (not flagged).
          qrValue: scanFor(treeId)?.qrValue ?? null,
          formData: shared,
          treatments: chosen.map((td) => ({ caseId: td.case_id, stepId: td.step_id, products: td.no_product ? [] : picks[td.todo_key] })),
        },
      });
      leave();
      clearShareReport(); // an unshared older report isn't what was just saved
      if (data.validationFlags.length) toast.success(tr("submitFlagged"));
      invalidateTreeLog(queryClient, treeId);
      goToTree(true);
    } catch (err) {
      const body = errorBody(err);
      const at = due.find((td) => td.case_id === body.caseId && td.step_id === body.stepId)?.todo_key;
      if (body.error === "submission_rejected" && typeof body.field === "string") {
        // A product problem belongs to its treatment; anything else to the shared fields.
        pointAt(body.field === productField?.field_id && at ? at : body.field, rejectionMessage(body as never, taskDef.fields, lang));
      } else if (body.error === "token_expired") {
        await openForm(logToken); // renewed token, same timings; entries are kept
        toast.error(tr("err_token_expired"), { duration: 8000 });
      } else if (body.error === "invalid_doer") {
        pointAt("doers", errorMessage(body, lang));
      } else {
        // Closed, or treated by someone else meanwhile: nothing was saved. Reload the list.
        const todo = due.find((td) => td.todo_key === at);
        const what = todo && treeQuery.data ? `${caseName(treeQuery.data, todo.case_id, lang)}: ` : "";
        toast.error(what + errorMessage(body, lang), { duration: 8000 });
        if (["step_already_done", "case_not_open", "invalid_step"].includes(body.error)) {
          queryClient.invalidateQueries({ queryKey: qk.workerTree(treeId) });
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  const loadError = treeQuery.error ?? defsQuery.error ?? startError
    ?? (defsQuery.data && !taskDef ? new ApiError(404, { error: "task_not_found" }) : null);
  if (loadError) {
    return (
      <Shell title={tr("formLoadError")} onBack={() => goToTree()}>
        <ErrorState error={loadError} onRetry={() => { treeQuery.refetch(); defsQuery.refetch(); openForm(logToken ?? draftToken?.token); }} />
      </Shell>
    );
  }
  const data = treeQuery.data;
  if (!data || !taskDef || !logToken) {
    return (
      <Shell title="…" onBack={() => goToTree()}>
        <div aria-busy className="space-y-4">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-alt" />)}</div>
      </Shell>
    );
  }

  return (
    <Shell title={tr("treatTreeTitle")} onBack={() => (dirty || uploading ? setConfirmExit(true) : goToTree())}>
      <p className="mb-2 flex items-center gap-2 text-lg text-muted">
        <span aria-hidden className="text-xl">💊</span>
        {data.tree.tree_id} · {zoneKey(data.tree.zone, data.tree.side)} · {varietyName(data.tree.variety, lang)}
      </p>
      <GpsChip gps={gps} onRetry={readGps} />

      {draftRestored && (
        <div role="status" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-status bg-status-tint p-3 text-sm text-status-ink">
          <span>↺ {tr("draftRestored")}</span>
          <button type="button" onClick={() => { setPicks({}); setShared((prev) => (prev.doers ? { doers: prev.doers } : {})); setDraftRestored(false); }}
            className="min-h-11 flex-shrink-0 rounded-lg border border-line bg-surface px-3 font-semibold text-body">
            {tr("discardDraft")}
          </button>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
        <RequiredLegend />
        <section id={fieldDomId(PICK_FIELD)} aria-labelledby="treat-pick" className="scroll-mt-24 space-y-3">
          <h2 id="treat-pick" className="text-lg font-semibold text-body">{tr("treatTreePick")} <RequiredMark /></h2>
          {error?.at === PICK_FIELD && <p role="alert" className="text-base font-semibold text-warning-ink">{error.message}</p>}
          {due.length === 0 && <p className="rounded-lg border border-line bg-surface p-4 text-base text-muted">{tr("treatTreeNone")}</p>}
          {due.map((td) => {
            const products = picks[td.todo_key];
            const on = products !== undefined;
            const hasError = error?.at === td.todo_key;
            const labelId = `${fieldDomId(td.todo_key)}-label`;
            return (
              <div key={td.todo_key} id={fieldDomId(td.todo_key)} data-testid="treat-item" data-step={td.step_id}
                className={`scroll-mt-24 rounded-lg bg-surface ${hasError ? "border-2 border-warning" : on ? "border-2 border-primary" : "border border-line"}`}>
                <button type="button" role="checkbox" aria-checked={on} onClick={() => setPick(td.todo_key, on ? null : [])}
                  className={`relative block min-h-15 w-full rounded-lg p-4 pr-10 text-left ${on ? "bg-primary-tint" : ""}`}>
                  {on && <SelectedCheck />}
                  <span className="block text-lg font-bold text-ink">{caseName(data, td.case_id, lang)}</span>
                  <span className="mt-1 block text-base text-body">{t({ th: td.action_th, my: td.action_my, en: td.action_en }, lang)}</span>
                  <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
                    <DueLabel todo={td} />
                    {td.no_product && <span className="text-muted">✋ {tr("stepNoProduct")}</span>}
                    {!td.confirmed && <span className="text-muted">📝 {tr("stepDraftBadge")}</span>}
                  </span>
                </button>
                {on && !td.no_product && productField && (
                  <div className="border-t border-line p-4">
                    <p id={labelId} className="mb-3 flex items-center gap-2 text-lg font-semibold text-body">
                      <span aria-hidden>{productField.label_icon}</span>{t(productField.label, lang)} <RequiredMark />
                    </p>
                    <ProductPicker labelledBy={labelId} options={productField.options ?? []} suggested={td.suggested_products}
                      value={products} onChange={(v) => setPick(td.todo_key, v)} />
                    {productField.hint && <p className="mt-2 text-sm text-muted">{t(productField.hint, lang)}</p>}
                  </div>
                )}
                {hasError && <p role="alert" className="px-4 pb-4 text-base font-semibold text-warning-ink">{error.message}</p>}
              </div>
            );
          })}
        </section>

        {due.length > 0 && <>
          <p className="pt-2 text-base font-semibold text-muted">{tr("treatTreeShared")}</p>
          <TaskFormRenderer
            fields={sharedFields}
            formData={shared}
            errorField={error?.at}
            errorMessage={error?.message}
            onUpload={onUpload}
            onChange={(field, value) => {
              setShared((prev) => {
                const next = { ...prev, [field]: value };
                if (value === undefined) delete next[field];
                return next;
              });
              if (error?.at === field) setError(null);
            }}
          />
          <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
            <div className="mx-auto max-w-md">
              <button type="submit" disabled={submitting || uploading}
                className="h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white transition active:bg-primary-press disabled:bg-surface-press">
                {submitting ? tr("submitting") : uploading ? tr("photoUploadingToast")
                  : chosen.length > 0 ? tr("treatTreeSave", { n: chosen.length }) : tr("submitButton")}
              </button>
            </div>
          </div>
        </>}
      </form>

      <ConfirmDialog
        open={confirmExit}
        title={tr("exitFormTitle")}
        message={tr("exitFormUnsaved")}
        confirmLabel={tr("exitFormSave")}
        onConfirm={() => { setConfirmExit(false); submitForm(formRef.current); }}
        altLabel={tr("exitFormDiscard")}
        altDestructive
        onAlt={() => { setConfirmExit(false); leave(); goToTree(); }}
        onCancel={() => setConfirmExit(false)}
      />
    </Shell>
  );
}

function Shell({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* No logout on the form: it sat one mis-tap away and discarded the entries. */}
      <WorkerHeader variant="back" title={title} onBack={onBack} hideLogout />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-4 pb-36">{children}</main>
    </div>
  );
}

function caseName(data: WorkerTree, caseId: string, lang: Parameters<typeof t>[1]) {
  const c = data.cases.find((x) => x.case_id === caseId);
  return c ? `${c.icon} ${t({ th: c.name_th, my: c.name_my, en: c.name_en }, lang)}` : "";
}
