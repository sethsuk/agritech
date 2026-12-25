"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import { daysBetween, formatDate, todayBkk } from "@/lib/time";
import type { ProblemCaseListRow } from "@/types/database";

/** A case's state at a glance: waiting to close, overdue (by how long), to do now, next due, closed. */
export function CaseStatusBadge({ row }: { row: Pick<ProblemCaseListRow, "status" | "overdue_count" | "oldest_overdue" | "next_due" | "due_now"> }) {
  const { lang, tr } = useT();
  if (row.status === "ready_to_close") {
    return <span data-testid="case-badge" className="rounded-full bg-primary-tint px-2 py-0.5 text-xs font-semibold text-primary-ink">🏁 {tr("caseStatus_ready_to_close")}</span>;
  }
  if (row.status === "closed") {
    return <span data-testid="case-badge" className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-semibold text-body">✓ {tr("caseStatus_closed")}</span>;
  }
  if (row.status === "voided") {
    return <span data-testid="case-badge" className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-semibold text-muted">{tr("caseStatus_voided")}</span>;
  }
  if (row.overdue_count > 0 && row.oldest_overdue) {
    return (
      <span data-testid="case-badge" className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
        ⏰ {tr("todoOverdue", { n: daysBetween(row.oldest_overdue, todayBkk()) })}
      </span>
    );
  }
  return (
    <span data-testid="case-badge" className="rounded-full bg-caution-tint px-2 py-0.5 text-xs font-semibold text-caution-ink">
      {row.due_now
        ? row.due_now > todayBkk() ? tr("todoDoBy", { date: formatDate(row.due_now, lang) }) : tr("todoDueToday")
        : row.next_due ? tr("nextTodoOn", { date: formatDate(row.next_due, lang) }) : tr("caseStatus_open")}
    </span>
  );
}
