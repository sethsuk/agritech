"use client";

import type { ProblemPlanStep, TaskFieldOption } from "@/types/database";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { addDays, formatDate } from "@/lib/time";
import { StepProducts } from "@/components/worker/ProductChips";

/**
 * A problem's plan as the sorting page previews it (farm, Dec 2026: "once we've named the
 * problem, why don't we see the medicine for it?"): each treatment by date with the products it
 * suggests — or that it uses none — and the dates of the follow-up checks. Calendar dates, not
 * day counts (farm, Dec 2026: "day 42" in Thai reads as a date), counted from `startsOn` — for a
 * new problem, the day it is sorted — and the same as the to-dos' (case_todos: a first treatment
 * has a few days' grace, so it says "do by").
 */
export function PlanPreview({ steps, options, startsOn }: { steps: ProblemPlanStep[]; options: TaskFieldOption[]; startsOn: string }) {
  const { lang, tr } = useT();
  const treats = steps.filter((s) => s.kind === "treat");
  const checks = steps.filter((s) => s.kind === "check");
  const dateOf = (s: ProblemPlanStep) => formatDate(addDays(startsOn, s.day_offset + s.grace_days), lang);
  const draft = steps.some((s) => !s.confirmed);

  return (
    <div className="mt-3 rounded-lg border border-line bg-surface p-3" data-testid="plan-preview">
      <p className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
        📋 {tr("planPreviewTitle")}
        {draft && <span className="text-xs font-normal text-muted">📝 {tr("stepDraftBadge")}</span>}
      </p>
      {steps.length === 0 && <p className="text-sm text-muted">{tr("planPreviewNone")}</p>}
      <ul className="space-y-3">
        {treats.map((s) => (
          <li key={s.step_id} data-testid="plan-preview-treat">
            <p className="text-sm text-body">
              <span className="font-semibold text-ink">💊 {s.grace_days > 0 ? tr("todoDoBy", { date: dateOf(s) }) : dateOf(s)}:</span>{" "}
              {t({ th: s.action_th, my: s.action_my, en: s.action_en }, lang)}
            </p>
            <div className="mt-1">
              <StepProducts noProduct={s.no_product} productIds={s.suggested_products} options={options} />
            </div>
          </li>
        ))}
      </ul>
      {checks.length > 0 && (
        <p className="mt-3 text-sm text-muted">
          🔍 {tr("planPreviewChecks", { n: checks.length, dates: checks.map(dateOf).join(" · ") })}
        </p>
      )}
    </div>
  );
}
