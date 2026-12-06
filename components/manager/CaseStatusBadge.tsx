"use client";

import { useT } from "@/lib/i18n/LanguageContext";
import { daysBetween, formatDate, todayBkk } from "@/lib/time";
import type { ProblemCaseListRow } from "@/types/database";

/** A case's state at a glance: waiting to close, overdue (by how long), next due, closed. */
export function CaseStatusBadge({ row }: { row: Pick<ProblemCaseListRow, "status" | "overdue_count" | "oldest_overdue" | "next_due"> }) {
  const { lang, tr } = useT();
  if (row.status === "ready_to_close") {
    return <span className="rounded-full bg-primary-tint px-2 py-0.5 text-xs font-semibold text-primary-ink">🏁 {tr("caseStatus_ready_to_close")}</span>;
  }
  if (row.status === "closed") {
    return <span className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-semibold text-body">✓ {tr("caseStatus_closed")}</span>;
  }
  if (row.status === "voided") {
    return <span className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-semibold text-muted">{tr("caseStatus_voided")}</span>;
  }
  if (row.overdue_count > 0 && row.oldest_overdue) {
    return (
      <span className="rounded-full bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
        ⏰ {tr("todoOverdue", { n: daysBetween(row.oldest_overdue, todayBkk()) })}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-caution-tint px-2 py-0.5 text-xs font-semibold text-caution-ink">
      {!row.next_due ? tr("caseStatus_open")
        : row.next_due === todayBkk() ? tr("todoDueToday")
        : tr("nextTodoOn", { date: formatDate(row.next_due, lang) })}
    </span>
  );
}
