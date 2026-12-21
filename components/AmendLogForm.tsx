"use client";

import { useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { errorMessage, formValueLabel } from "@/lib/i18n/labels";
import { api, errorBody } from "@/lib/client/api";
import { TaskFormRenderer } from "@/components/worker/TaskFormRenderer";
import { FieldValue } from "@/components/FieldValue";
import { ReasonField } from "@/components/worker/ReasonField";
import type { DbTaskDefinition, TaskField } from "@/types/database";

/**
 * Fields that identify which set or problem case a record belongs to can't be corrected
 * (the server refuses with locked_field) — moving fruit between sets is a void-and-relog,
 * a wrong diagnosis is changed by a manager on the case. Photos are evidence of the visit
 * and stay as taken (the server keeps them whatever is sent). All are shown read-only.
 */
const isLockedField = (taskType: string, f: TaskField) =>
  f.type === "set_picker" || f.type === "photo" || f.type === "problem_picker" ||
  (taskType === "bloom_log" && f.field_id === "color");

export type AmendMode = "correct" | "void";

/**
 * The correct / void form for one record, shared by the worker's "my logs" (own records,
 * today only) and the manager's log detail (any record). `endpoint` is the record's API
 * base, e.g. `/api/my-logs/<id>` or `/api/manager/logs/<id>`; `/correct` or `/void` is
 * appended. `sticky` pins the submit button to the bottom of the screen (worker phones).
 */
export function AmendLogForm({
  mode, endpoint, taskDef: fullDef, taskType, currentFormData, onDone, sticky = false, hideProduct = false,
}: {
  mode: AmendMode;
  endpoint: string;
  taskDef: DbTaskDefinition;
  taskType: string;
  currentFormData: Record<string, unknown>;
  onDone: () => void;
  sticky?: boolean;
  /** The record's step uses no product (040): no product picker (an existing value is kept). */
  hideProduct?: boolean;
}) {
  const { lang, tr } = useT();
  const taskDef = hideProduct
    ? { ...fullDef, fields: fullDef.fields.filter((f) => f.type !== "product_picker") }
    : fullDef;
  const [formData, setFormData] = useState<Record<string, unknown>>(() => ({ ...currentFormData }));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setReasonError(true);
      document.getElementById("reason")?.focus();
      return;
    }
    setSaving(true);
    try {
      if (mode === "correct") {
        await api(`${endpoint}/correct`, { method: "POST", json: { formData, reason } });
        toast.success(tr("correctionSuccessToast"));
      } else {
        await api(`${endpoint}/void`, { method: "POST", json: { reason } });
        toast.success(tr("voidSuccessToast"));
      }
      onDone();
    } catch (err) {
      toast.error(errorMessage(errorBody(err), lang, { fields: taskDef.fields }), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  }

  const reasonProps = {
    value: reason,
    onChange: (v: string) => { setReason(v); if (v.trim()) setReasonError(false); },
    error: reasonError ? tr("reasonRequiredError") : undefined,
  };
  const submitLabel = saving ? tr("submitting") : mode === "correct" ? tr("saveCorrectionButton") : tr("voidButton");

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {mode === "correct" ? (
        <>
          {taskDef.fields.filter((f) => isLockedField(taskType, f)).map((f) => (
            <div key={f.field_id} className="rounded-lg border border-line bg-surface-alt p-4 text-base text-muted">
              🔒 {t(f.label, lang)}
              {f.type === "photo" ? <div className="mt-2"><FieldValue field={f} value={formData[f.field_id]} /></div>
                : f.type !== "set_picker" && `: ${formValueLabel(f, formData[f.field_id], lang)}`}
            </div>
          ))}
          <TaskFormRenderer
            fields={taskDef.fields.filter((f) => !isLockedField(taskType, f))}
            formData={formData}
            onChange={(field, value) => setFormData((prev) => {
              const next = { ...prev, [field]: value };
              if (value === undefined) delete next[field];
              return next;
            })}
          />
          <ReasonField label={tr("correctReasonLabel")} placeholder={tr("correctReasonPlaceholder")} {...reasonProps} />
        </>
      ) : (
        <>
          <div className="rounded-lg border border-warning bg-warning-tint p-4">
            <p className="text-lg font-semibold text-warning-ink">{tr("voidConfirmTitle")}</p>
            <p className="mt-1 text-base text-body">{tr("voidConfirmMessage")}</p>
          </div>
          <ReasonField label={tr("voidReasonLabel")} placeholder={tr("voidReasonPlaceholder")} {...reasonProps} />
        </>
      )}
      <SubmitButton label={submitLabel} disabled={saving} destructive={mode === "void"} sticky={sticky} />
    </form>
  );
}

function SubmitButton({ label, disabled, destructive, sticky }: { label: string; disabled: boolean; destructive: boolean; sticky: boolean }) {
  const button = (
    <button
      type="submit"
      disabled={disabled}
      className={`h-15 w-full rounded-lg text-lg font-semibold text-white disabled:bg-surface-press ${
        destructive ? "bg-warning active:bg-warning-press" : "bg-primary active:bg-primary-press"
      }`}
    >
      {label}
    </button>
  );
  if (!sticky) return button;
  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface p-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
      <div className="mx-auto max-w-md">{button}</div>
    </div>
  );
}
