"use client";

import { useState } from "react";
import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";

const SPECIAL = ["none", "other"];

/**
 * The product actually used. The plan step's suggested products come first; the rest of
 * the farm register is one tap away ("show all products"), with "no product" and "other"
 * always visible. Nothing here prescribes a dose — the farm deferred rates; the worker
 * records the amount on the next field.
 */
export function ProductPicker({
  options, value, onChange, suggested = [], labelledBy,
}: {
  options: TaskFieldOption[];
  value: string | null;
  onChange: (v: string) => void;
  suggested?: string[];
  labelledBy?: string;
}) {
  const { lang, tr } = useT();
  const products = options.filter((o) => !SPECIAL.includes(o.value));
  const special = options.filter((o) => SPECIAL.includes(o.value));
  const top = products.filter((o) => suggested.includes(o.value));
  const rest = products.filter((o) => !suggested.includes(o.value));
  // Show everything when nothing is suggested, or when the current value isn't suggested.
  const [showAll, setShowAll] = useState(top.length === 0 || rest.some((o) => o.value === value));

  const button = (opt: TaskFieldOption) => (
    <button
      key={opt.value}
      type="button"
      role="radio"
      aria-checked={value === opt.value}
      onClick={() => onChange(opt.value)}
      className={`relative flex min-h-15 w-full items-center gap-3 rounded-lg px-4 py-3 pr-10 text-left ${
        value === opt.value ? "bg-primary-tint ring-2 ring-primary text-primary-ink" : "bg-surface-alt text-body"
      }`}
    >
      {value === opt.value && <SelectedCheck />}
      <span aria-hidden className="text-xl">{opt.icon}</span>
      <span className="text-base font-semibold">{t(opt.label, lang)}</span>
    </button>
  );

  return (
    <div className="space-y-2" role="radiogroup" aria-labelledby={labelledBy}>
      {top.length > 0 && <p className="text-sm font-semibold text-muted">{tr("suggestedForStep")}</p>}
      {top.map(button)}
      {showAll ? (
        <>
          {top.length > 0 && <p className="pt-2 text-sm font-semibold text-muted">{tr("otherProducts")}</p>}
          {rest.map(button)}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-15 w-full rounded-lg border-2 border-dashed border-line text-base font-semibold text-body"
        >
          {tr("showAllProducts", { n: rest.length })}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2 pt-2">{special.map(button)}</div>
    </div>
  );
}
