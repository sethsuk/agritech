"use client";

import { useState } from "react";
import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";
import { PRODUCT_NONE } from "@/lib/validation/fields";
import { ProductThumb } from "./ProductChips";

const SPECIAL = ["none", "other"];
const OTHER = "other";

/**
 * The products actually used — any number, since the farm often mixes several into one
 * application. The plan step's suggested products come first; the rest of the farm
 * register is one tap away ("show all products"), with "no product" always visible.
 * "Other (write it in the note)" is retired (owner, 21 Dec 2026: workers found it confusing;
 * the register now holds what the plans call for): it shows only on an older record that
 * has it ticked, so a correction can untick it. The server still accepts it on old records. "No product" clears the others and vice versa. Nothing here prescribes a dose —
 * the farm deferred rates, and only the product is recorded (no amount — farm, Dec 2026).
 */
export function ProductPicker({
  options, value, onChange, suggested = [], suggestedLabel, labelledBy,
}: {
  options: TaskFieldOption[];
  value: string[];
  onChange: (v: string[]) => void;
  suggested?: string[];
  /** Heading over the suggested products (default: "suggested for this step"). */
  suggestedLabel?: string;
  labelledBy?: string;
}) {
  const { lang, tr } = useT();
  const products = options.filter((o) => !SPECIAL.includes(o.value));
  const special = options.filter((o) => SPECIAL.includes(o.value) && (o.value !== OTHER || value.includes(OTHER)));
  const top = products.filter((o) => suggested.includes(o.value));
  const rest = products.filter((o) => !suggested.includes(o.value));
  // Show everything when nothing is suggested, or when a ticked product isn't suggested.
  const [showAll, setShowAll] = useState(top.length === 0 || rest.some((o) => value.includes(o.value)));

  const toggle = (v: string) => {
    let next: string[];
    if (value.includes(v)) next = value.filter((x) => x !== v);
    else if (v === PRODUCT_NONE) next = [v];
    else next = [...value.filter((x) => x !== PRODUCT_NONE), v];
    // Keep option order, so the same picks always store the same value.
    onChange(options.map((o) => o.value).filter((o) => next.includes(o)));
  };

  const button = (opt: TaskFieldOption) => {
    const on = value.includes(opt.value);
    const isProduct = !SPECIAL.includes(opt.value);
    // A product row: its photo (tap to zoom, kept outside the checkbox so the tap doesn't tick
    // it), then the name and what the bottle looks like — for workers who can't read the name.
    return (
      <div key={opt.value} className={`relative flex items-center gap-3 rounded-lg ${isProduct ? "pl-2" : ""} ${
        on ? "bg-primary-tint ring-2 ring-primary text-primary-ink" : "bg-surface-alt text-body"
      }`}>
        {isProduct && <ProductThumb option={opt} />}
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          onClick={() => toggle(opt.value)}
          className={`flex min-h-15 min-w-0 flex-1 items-center gap-3 py-3 pr-10 text-left ${isProduct ? "" : "pl-4"}`}
        >
          {on && <SelectedCheck />}
          {!isProduct && <span aria-hidden className="text-xl">{opt.icon}</span>}
          <span className="min-w-0">
            <span className="block text-base font-semibold">{t(opt.label, lang)}</span>
            {opt.hint && <span className="block text-sm text-muted" data-testid="product-hint">{t(opt.hint, lang)}</span>}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-2" role="group" aria-labelledby={labelledBy}>
      <p className="text-sm text-muted">{tr("pickAllProductsUsed")}</p>
      {top.length > 0 && <p className="text-sm font-semibold text-muted" data-testid="suggested-products">{suggestedLabel ?? tr("suggestedForStep")}</p>}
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
