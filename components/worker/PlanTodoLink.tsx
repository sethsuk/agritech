"use client";

import Link from "next/link";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { daysBetween, formatDate, todayBkk } from "@/lib/time";
import type { CareTodo } from "@/types/database";

/** URL of the form for one care-plan step (030). */
export function planTodoHref(todo: Pick<CareTodo, "tree_id" | "plan_id" | "step_id" | "task_def_id">) {
  return `/tree/${todo.tree_id}/task/${todo.task_def_id}?plan=${todo.plan_id}&step=${encodeURIComponent(todo.step_id)}`;
}

/** "Overdue 3 days" / "By 30 Dec" / "From 15 Dec" for a plan step's window. */
export function PlanDueLabel({ todo }: { todo: Pick<CareTodo, "start_date" | "end_date" | "overdue" | "visible" | "done" | "awaiting_confirmation"> }) {
  const { lang, tr } = useT();
  if (todo.done) return <span className="text-primary-ink">✓ {tr("todoDone")}</span>;
  if (todo.awaiting_confirmation) return <span className="font-semibold text-status-ink">⏳ {tr("planAwaitingConfirm")}</span>;
  if (todo.overdue) {
    return <span className="font-semibold text-warning-ink">⏰ {tr("todoOverdue", { n: daysBetween(todo.end_date, todayBkk()) })}</span>;
  }
  if (!todo.visible) return <span className="text-muted">{tr("planStepFrom", { date: formatDate(todo.start_date, lang) })}</span>;
  if (todo.end_date === todayBkk()) return <span className="font-semibold text-caution-ink">{tr("todoDueToday")}</span>;
  return <span className="text-caution-ink">{tr("planStepBy", { date: formatDate(todo.end_date, lang) })}</span>;
}

/**
 * One plan step as a big tap target: the farm's task id and title, its window, and — for a
 * step only a supervisor may log, seen by a worker — a locked card instead of a link.
 */
export function PlanTodoLink({ todo, locked = false, title }: { todo: CareTodo; locked?: boolean; title?: string }) {
  const { lang, tr } = useT();
  locked ||= todo.awaiting_confirmation;
  const body = (
    <>
      <span aria-hidden className="text-2xl">
        {todo.task_def_id === "care_approval_v1" ? "✅" : todo.task_def_id === "care_group_v1" ? "🏷️" : todo.repeat_days ? "🐛" : "🗓️"}
      </span>
      <span className="min-w-0 flex-1">
        {title && <span className="block text-base font-bold text-ink">{title}</span>}
        <span className="block text-base font-semibold text-ink">
          {todo.step_id} · {t({ th: todo.title_th, my: todo.title_my, en: todo.title_en }, lang)}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
          <PlanDueLabel todo={todo} />
          {todo.staff_only && <span className="text-muted">👷 {tr("planStepStaffOnly")}</span>}
          {todo.repeat_days && todo.repeat_round > 0 && !todo.done && !todo.awaiting_confirmation && (
            <span className="font-semibold text-caution-ink">🔁 {tr("planRepeatRound", { n: todo.repeat_round + 1, days: todo.repeat_days })}</span>
          )}
        </span>
      </span>
      {!locked && <span aria-hidden className="text-2xl text-muted">›</span>}
    </>
  );
  const cls = `flex min-h-15 w-full items-start gap-3 rounded-lg border px-4 py-3 ${
    todo.overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"
  }`;
  // A worker's "gone" waiting for the supervisor (who confirms it on the supervisor tree page).
  if (todo.awaiting_confirmation) return <div className={cls} data-testid="plan-todo-awaiting">{body}</div>;
  if (locked) return <div className={`${cls} opacity-70`} data-testid="plan-todo-locked">{body}</div>;
  return <Link href={planTodoHref(todo)} className={`${cls} active:bg-surface-alt`} data-testid="plan-todo">{body}</Link>;
}
