"use client";

import { useState } from "react";
import type { ProblemGroup, TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";
import { useRadioGroup } from "@/lib/client/useRadioGroup";

const GROUPS: { group: ProblemGroup; icon: string }[] = [
  { group: "disease", icon: "🦠" },
  { group: "pest", icon: "🐛" },
  { group: "soil_nutrient", icon: "🧪" },
  { group: "other", icon: "❓" },
];

/**
 * Pick a problem in two taps: its group (disease / pest / soil & nutrients / other), then
 * the problem. Twenty-odd problems in one grid was too long to scan on a phone. "Not sure"
 * sits in "other" for the crew lead to diagnose. Options come from problem_types (filled in
 * by the server), each tagged with its group.
 */
export function ProblemPicker({
  options, value, onChange, labelledBy, disabled = [],
}: {
  options: TaskFieldOption[];
  value: string | null;
  onChange: (v: string) => void;
  labelledBy?: string;
  /** Problems already open on this tree: shown, but can't be picked (it has a case already). */
  disabled?: string[];
}) {
  const { lang, tr } = useT();
  const selectedGroup = options.find((o) => o.value === value)?.group ?? null;
  const [group, setGroup] = useState<ProblemGroup | null>(selectedGroup);
  const shown = options.filter((o) => o.group === group);
  const radio = useRadioGroup(shown.map((o) => o.value), value, onChange, disabled);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="tablist" aria-labelledby={labelledBy}>
        {GROUPS.filter((g) => options.some((o) => o.group === g.group)).map((g) => (
          <button
            key={g.group}
            type="button"
            role="tab"
            aria-selected={group === g.group}
            onClick={() => setGroup(g.group)}
            className={`flex min-h-15 items-center justify-center gap-2 rounded-lg px-3 text-base font-semibold ${
              group === g.group ? "bg-primary text-white" : "border border-line bg-surface-alt text-body"
            }`}
          >
            <span aria-hidden>{g.icon}</span>
            {tr(`problemGroup_${g.group}`)}
          </button>
        ))}
      </div>

      {group === null ? (
        <p className="text-base text-muted">{tr("problemPickGroupFirst")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-labelledby={labelledBy}>
          {shown.map((opt, i) => {
            const off = disabled.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                {...radio(i)}
                disabled={off}
                onClick={() => onChange(opt.value)}
                className={`relative flex min-h-15 items-center gap-3 rounded-lg px-4 py-3 pr-10 text-left ${
                  value === opt.value ? "bg-primary-tint ring-2 ring-primary text-primary-ink"
                    : off ? "bg-surface-alt text-muted opacity-60" : "bg-surface-alt text-body"
                }`}
              >
                {value === opt.value && <SelectedCheck />}
                <span aria-hidden className="text-xl">{opt.icon}</span>
                <span className="min-w-0">
                  <span className="block text-lg font-semibold">{t(opt.label, lang)}</span>
                  {off && <span className="block text-sm">{tr("problemAlreadyOpenShort")}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
