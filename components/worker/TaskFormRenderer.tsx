"use client";

import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import type { SetState, TaskField } from "@/types/database";
import { RequiredMark } from "@/components/FormField";
import { isRequired } from "@/lib/validation/fields";
import { NumericCounter } from "./NumericCounter";
import { ColorPicker } from "./ColorPicker";
import { SeverityPicker } from "./SeverityPicker";
import { IconDropdown } from "./IconDropdown";
import { GradeCounter } from "./GradeCounter";
import { SetPicker } from "./SetPicker";
import { Toggle } from "./Toggle";
import { ProblemPicker } from "./ProblemPicker";
import { ProductPicker } from "./ProductPicker";
import { MultiChoice } from "./MultiChoice";
import { WorkerMultiPicker } from "./WorkerMultiPicker";
import { PhotoSet } from "./PhotoSet";
import { photoUrls } from "@/lib/photoValue";
import { PhotoCapture } from "./PhotoCapture";
import { TEXT_MAX_LENGTH } from "@/lib/validation/fields";
import type { OnUpload } from "@/lib/client/usePhotoUploads";

type Props = {
  fields: TaskField[];
  formData: Record<string, unknown>;
  onChange: (fieldId: string, value: unknown) => void;
  /** The tree's open sets — for set_picker fields, and to grey out ribbons in use on bloom. */
  openSets?: SetState[];
  /** Field to highlight (the one the server rejected, or the first missing one). */
  errorField?: string | null;
  errorMessage?: string | null;
  /** product_picker: the plan step's suggested products, listed first. */
  suggestedProducts?: string[];
  /** problem_picker: problems already open on this tree (a second report is refused). */
  disabledProblems?: string[];
  /** Problems open on the tree that someone else reported (value → name) — see ProblemPicker. */
  problemsReportedBy?: Record<string, string>;
  /** photo fields: an upload started / ended (usePhotoUploads) — hold Submit meanwhile. */
  onUpload?: OnUpload;
};

/** DOM id of a field's card, so the page can scroll the offending field into view. */
export const fieldDomId = (fieldId: string) => `field-${fieldId}`;

/**
 * Renders a task form generically from `task_definitions.fields`. Adding a field type
 * means a case here, a widget, and (if it needs checking) a case in lib/validation.
 */
export function TaskFormRenderer({ fields, formData, onChange, openSets = [], errorField, errorMessage, suggestedProducts, disabledProblems, problemsReportedBy, onUpload }: Props) {
  const { lang, tr } = useT();

  return (
    <div className="space-y-4">
      {fields.map((field) => {
        const raw = formData[field.field_id];
        const hasError = errorField === field.field_id;
        const labelId = `${fieldDomId(field.field_id)}-label`;

        let control: React.ReactNode = null;
        if (field.type === "numeric_counter" || field.type === "slider") {
          const num = typeof raw === "number" ? raw : null;
          control = (
            <>
              <NumericCounter
                value={num}
                min={field.min}
                max={field.max}
                default_value={field.default_value}
                step={field.step}
                onChange={(v) => onChange(field.field_id, v)}
              />
              {field.warn_below !== undefined && num !== null && num < field.warn_below && (
                <p className="mt-2 text-base text-caution-ink">⚠️ {tr("warnBelow")} ({field.warn_below})</p>
              )}
              {field.warn_above !== undefined && num !== null && num > field.warn_above && (
                <p className="mt-2 text-base text-caution-ink">⚠️ {tr("warnAbove")} ({field.warn_above})</p>
              )}
            </>
          );
        } else if (field.type === "color_picker") {
          control = (
            <ColorPicker labelledBy={labelId}
              options={field.options ?? []}
              value={typeof raw === "string" ? raw : null}
              onChange={(v) => onChange(field.field_id, v)}
              // On a bloom log, a ribbon already on an open set can't start a new one.
              disabledValues={field.field_id === "color" ? openSets.map((s) => s.color) : []}
              disabledNote={tr("ribbonInUseShort")}
            />
          );
        } else if (field.type === "severity_picker") {
          control = (
            <SeverityPicker labelledBy={labelId} options={field.options ?? []} value={typeof raw === "string" ? raw : null} onChange={(v) => onChange(field.field_id, v)} />
          );
        } else if (field.type === "dropdown") {
          control = (
            <IconDropdown labelledBy={labelId} options={field.options ?? []} value={typeof raw === "string" ? raw : null} onChange={(v) => onChange(field.field_id, v)} />
          );
        } else if (field.type === "grade_counter") {
          control = (
            <GradeCounter
              options={field.options ?? []}
              value={raw && typeof raw === "object" ? (raw as Record<string, number>) : null}
              min={field.min}
              max={field.max}
              step={field.step}
              onChange={(v) => onChange(field.field_id, v)}
            />
          );
        } else if (field.type === "set_picker") {
          control = <SetPicker labelledBy={labelId} sets={openSets} value={typeof raw === "string" ? raw : null} onChange={(v) => onChange(field.field_id, v)} />;
        } else if (field.type === "toggle") {
          control = <Toggle labelledBy={labelId} value={raw === true} onChange={(v) => onChange(field.field_id, v)} />;
        } else if (field.type === "problem_picker") {
          control = (
            <ProblemPicker labelledBy={labelId} options={field.options ?? []} disabled={disabledProblems} reportedBy={problemsReportedBy}
              // Older drafts hold one problem as a plain string.
              value={Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : []}
              onChange={(v) => onChange(field.field_id, v.length ? v : undefined)} />
          );
        } else if (field.type === "product_picker") {
          control = (
            <ProductPicker labelledBy={labelId} options={field.options ?? []} suggested={suggestedProducts}
              // Older logs and drafts hold one product as a plain string.
              value={Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : []}
              onChange={(v) => onChange(field.field_id, v.length ? v : undefined)} />
          );
        } else if (field.type === "multi_choice") {
          control = (
            <MultiChoice labelledBy={labelId} options={field.options ?? []}
              value={Array.isArray(raw) ? (raw as string[]) : []}
              // An empty selection is "not filled in", not [] — keeps drafts and required checks simple.
              onChange={(v) => onChange(field.field_id, v.length ? v : undefined)} />
          );
        } else if (field.type === "worker_multi_picker") {
          control = (
            <WorkerMultiPicker labelledBy={labelId} options={field.options ?? []}
              value={Array.isArray(raw) ? (raw as string[]) : []}
              onChange={(v) => onChange(field.field_id, v.length ? v : undefined)} />
          );
        } else if (field.type === "photo") {
          const max = field.max_photos ?? 1;
          control = max > 1
            ? <PhotoSet max={max} value={photoUrls(raw)} onUpload={onUpload} onChange={(v) => onChange(field.field_id, v.length ? v : undefined)} />
            : <PhotoCapture photoUrl={typeof raw === "string" ? raw : null} onUpload={onUpload} onChange={(v) => onChange(field.field_id, v ?? undefined)} />;
        } else if (field.type === "text") {
          control = (
            <textarea
              aria-labelledby={labelId}
              value={typeof raw === "string" ? raw : ""}
              maxLength={TEXT_MAX_LENGTH}
              rows={3}
              onChange={(e) => onChange(field.field_id, e.target.value === "" ? undefined : e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
            />
          );
        }
        if (!control) return null;

        return (
          <div
            key={field.field_id}
            id={fieldDomId(field.field_id)}
            role="group"
            aria-labelledby={labelId}
            aria-describedby={hasError && errorMessage ? `${fieldDomId(field.field_id)}-error` : undefined}
            className={`scroll-mt-24 rounded-lg bg-surface p-4 ${hasError ? "border-2 border-warning" : "border border-line"}`}
          >
            <p id={labelId} className="mb-3 flex items-center gap-2 text-lg font-semibold text-body">
              <span aria-hidden>{field.label_icon}</span>
              <span>{t(field.label, lang)}</span>
              {isRequired(field, formData) && <RequiredMark />}
            </p>
            {control}
            {field.hint && <p className="mt-2 text-sm text-muted">{t(field.hint, lang)}</p>}
            {hasError && errorMessage && (
              <p id={`${fieldDomId(field.field_id)}-error`} role="alert" className="mt-2 text-base font-semibold text-warning-ink">{errorMessage}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
