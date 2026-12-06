"use client";

import type { TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useLang } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";
import { useRadioGroup } from "@/lib/client/useRadioGroup";

type Props = {
  options: TaskFieldOption[];
  value: string | null;
  onChange: (v: string) => void;
  labelledBy?: string;
};

// Severity escalates through the semantic palette: safe → caution → warning tint
// → solid warning. Intensity, not hue, carries the ranking.
const severityColor: Record<string, string> = {
  none: "bg-primary-tint ring-primary text-primary-ink",
  mild: "bg-caution-tint ring-caution text-caution-ink",
  low: "bg-caution-tint ring-caution text-caution-ink",
  moderate: "bg-warning-tint ring-warning text-warning-ink",
  severe: "bg-warning ring-warning-press text-white",
  // Problem severity 1–4 (024) and a follow-up check's outcome.
  "1": "bg-caution-tint ring-caution text-caution-ink",
  "2": "bg-warning-tint ring-caution text-warning-ink",
  "3": "bg-warning-tint ring-warning text-warning-ink",
  "4": "bg-warning ring-warning-press text-white",
  better: "bg-primary-tint ring-primary text-primary-ink",
  same: "bg-caution-tint ring-caution text-caution-ink",
  worse: "bg-warning ring-warning-press text-white",
};

export function SeverityPicker({ options, value, onChange, labelledBy }: Props) {
  const { lang } = useLang();
  const radio = useRadioGroup(options.map((o) => o.value), value, onChange);
  return (
    <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((opt, i) => (
        <button
          key={opt.value}
          type="button"
          {...radio(i)}
          onClick={() => onChange(opt.value)}
          className={`relative flex min-h-15 flex-col items-center gap-2 rounded-lg p-4 transition ${
            value === opt.value
              ? `ring-4 ${severityColor[opt.value] ?? "ring-primary bg-primary-tint text-primary-ink"} border border-line`
              : "bg-surface-alt text-body"
          }`}
        >
          {value === opt.value && <SelectedCheck />}
          <span aria-hidden className="text-3xl">{opt.icon}</span>
          <span className="text-lg font-semibold">{t(opt.label, lang)}</span>
        </button>
      ))}
    </div>
  );
}
