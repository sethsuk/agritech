"use client";

import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useLang } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";

/** Tick any number of options (where on the tree…). Value: the ticked values, in option order. */
export function MultiChoice({
  options, value, onChange, labelledBy,
}: { options: TaskFieldOption[]; value: string[]; onChange: (v: string[]) => void; labelledBy?: string }) {
  const { lang } = useLang();
  const toggle = (v: string) => {
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    onChange(options.map((o) => o.value).filter((o) => next.includes(o)));
  };
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby={labelledBy}>
      {options.map((opt) => {
        const on = value.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => toggle(opt.value)}
            className={`relative flex min-h-15 items-center gap-2 rounded-lg px-3 py-2 pr-9 text-left ${
              on ? "bg-primary-tint ring-2 ring-primary text-primary-ink" : "bg-surface-alt text-body"
            }`}
          >
            {on && <SelectedCheck />}
            <span aria-hidden className="text-xl">{opt.icon}</span>
            <span className="text-base font-semibold">{t(opt.label, lang)}</span>
          </button>
        );
      })}
    </div>
  );
}
