"use client";

import Link from "next/link";
import { t } from "@/lib/i18n/t";
import { useT } from "@/lib/i18n/LanguageContext";
import { daysBetween, formatDate, todayBkk } from "@/lib/time";
import type { CaseTodo } from "@/types/database";

/** URL of the form for one problem to-do (treat / check step of a case). */
export function caseTodoHref(todo: Pick<CaseTodo, "tree_id" | "case_id" | "step_id" | "kind">, defIds: { treat: string; check: string }) {
  const def = todo.kind === "treat" ? defIds.treat : defIds.check;
  const step = todo.step_id ? `&step=${encodeURIComponent(todo.step_id)}` : "";
  return `/tree/${todo.tree_id}/task/${def}?case=${todo.case_id}${step}`;
}

/** "Overdue 3 days" / "Due today" / "Do by 12 Dec" (to do now, days left) / "Due 12 Dec". */
export function DueLabel({ todo }: { todo: Pick<CaseTodo, "due_date" | "overdue" | "due_today" | "done"> }) {
  const { lang, tr } = useT();
  if (todo.done) return <span className="text-primary-ink">✓ {tr("todoDone")}</span>;
  if (todo.overdue) {
    return <span className="font-semibold text-warning-ink">⏰ {tr("todoOverdue", { n: daysBetween(todo.due_date, todayBkk()) })}</span>;
  }
  if (todo.due_today && todo.due_date > todayBkk()) {
    return <span className="font-semibold text-caution-ink">{tr("todoDoBy", { date: formatDate(todo.due_date, lang) })}</span>;
  }
  if (todo.due_today) return <span className="font-semibold text-caution-ink">{tr("todoDueToday")}</span>;
  return <span className="text-muted">{tr("todoDueOn", { date: formatDate(todo.due_date, lang) })}</span>;
}

/**
 * One problem to-do as a big tap target: what to do (the step's instruction), when, and a
 * "draft" mark until the farm confirms the step.
 */
export function CaseTodoLink({
  todo, href, title,
}: { todo: CaseTodo; href: string; title?: string }) {
  const { lang, tr } = useT();
  return (
    <Link
      href={href}
      className={`flex min-h-15 w-full items-start gap-3 rounded-lg border px-4 py-3 active:bg-surface-alt ${
        todo.overdue ? "border-warning bg-warning-tint" : "border-line bg-surface"
      }`}
    >
      <span aria-hidden className="text-2xl">{todo.kind === "treat" ? "💊" : "🔍"}</span>
      <span className="min-w-0 flex-1">
        {title && <span className="block text-base font-bold text-ink">{title}</span>}
        <span className="block text-base font-semibold text-ink">
          {tr(todo.kind === "treat" ? "todoTreat" : "todoCheck")}: {t({ th: todo.action_th, my: todo.action_my, en: todo.action_en }, lang)}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 text-sm">
          <DueLabel todo={todo} />
          {!todo.confirmed && <span className="text-muted">📝 {tr("stepDraftBadge")}</span>}
        </span>
      </span>
      <span aria-hidden className="text-2xl text-muted">›</span>
    </Link>
  );
}
