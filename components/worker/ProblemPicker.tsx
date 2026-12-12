"use client";

import { useState } from "react";
import type { ProblemGroup, TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";

const GROUPS: { group: ProblemGroup; icon: string }[] = [
  { group: "disease", icon: "🦠" },
  { group: "pest", icon: "🐛" },
  { group: "soil_nutrient", icon: "🧪" },
  { group: "other", icon: "❓" },
];

/**
 * Pick the problems found: a group (disease / pest / soil & nutrients / other), then tick
 * problems — any number, across groups (a tree often has more than one; each becomes its own
 * case). Twenty-odd problems in one grid was too long to scan on a phone. "Not sure" sits in
 * "other" for the crew lead to diagnose. Options come from problem_types (filled in by the
 * server), each tagged with its group.
 */
export function ProblemPicker({
  options, value, onChange, labelledBy, disabled = [], reportedBy = {},
}: {
  options: TaskFieldOption[];
  value: string[];
  onChange: (v: string[]) => void;
  labelledBy?: string;
  /** Problems this person already reported, still open: shown, can't be picked again. */
  disabled?: string[];
  /** Problems open on this tree that someone else reported (value → their name): pickable —
   *  this report is added to that case (035) — with a note saying so. */
  reportedBy?: Record<string, string>;
}) {
  const { lang, tr } = useT();
  const selectedGroup = options.find((o) => value.includes(o.value))?.group ?? null;
  const [group, setGroup] = useState<ProblemGroup | null>(selectedGroup);
  const shown = options.filter((o) => o.group === group);
  const picked = options.filter((o) => value.includes(o.value));
  const countIn = (g: ProblemGroup) => picked.filter((o) => o.group === g).length;
  // Keep option order, so the same picks always store the same value.
  const toggle = (v: string) => {
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    onChange(options.map((o) => o.value).filter((o) => next.includes(o)));
  };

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
            {countIn(g.group) > 0 && (
              <span className={`rounded-full px-2 text-sm ${group === g.group ? "bg-white text-primary-ink" : "bg-primary text-white"}`}>
                {countIn(g.group)}
              </span>
            )}
          </button>
        ))}
      </div>

      <p className="text-sm text-muted">{tr("pickAllProblemsFound")}</p>
      {picked.length > 0 && (
        <p className="text-base font-semibold text-primary-ink" data-testid="problems-picked">
          {tr("problemsPicked", { n: picked.length })}: {picked.map((o) => `${o.icon} ${t(o.label, lang)}`).join(", ")}
        </p>
      )}

      {group === null ? (
        <p className="text-base text-muted">{tr("problemPickGroupFirst")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2" role="group" aria-labelledby={labelledBy}>
          {shown.map((opt) => {
            const off = disabled.includes(opt.value);
            const on = value.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={off}
                onClick={() => toggle(opt.value)}
                className={`relative flex min-h-15 items-center gap-3 rounded-lg px-4 py-3 pr-10 text-left ${
                  on ? "bg-primary-tint ring-2 ring-primary text-primary-ink"
                    : off ? "bg-surface-alt text-muted opacity-60" : "bg-surface-alt text-body"
                }`}
              >
                {on && <SelectedCheck />}
                <span aria-hidden className="text-xl">{opt.icon}</span>
                <span className="min-w-0">
                  <span className="block text-lg font-semibold">{t(opt.label, lang)}</span>
                  {off && <span className="block text-sm">{tr("problemReportedByYouShort")}</span>}
                  {!off && reportedBy[opt.value] !== undefined && (
                    <span className="block text-sm text-status-ink" data-testid="problem-reported-by">
                      {tr("problemReportedByOtherShort", { name: reportedBy[opt.value] || "—" })}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
