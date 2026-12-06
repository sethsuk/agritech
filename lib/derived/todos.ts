import type { CaseTodo } from "@/types/database";

/**
 * Which of a case's plan steps a worker should be shown, from the case_todos view rows.
 *
 *  - Every treat step that is due (today or overdue) and not done — each is separate work
 *    (week 2's fungicide doesn't replace week 1's root inspection).
 *  - Only ONE check: the latest one that is due. A single check covers every earlier check
 *    (case_todos marks them done once any check is logged on/after their due date) and the
 *    rolling severity follow-up, so listing three overdue checks would ask for work that one
 *    visit does.
 *
 * Sorted: overdue first, then by due date, treat before check on the same day.
 */
export function actionableTodos<T extends CaseTodo>(todos: T[]): T[] {
  const byCase = new Map<string, T[]>();
  for (const t of todos) {
    if (t.done || !(t.overdue || t.due_today)) continue;
    byCase.set(t.case_id, [...(byCase.get(t.case_id) ?? []), t]);
  }
  const out: T[] = [];
  for (const due of byCase.values()) {
    out.push(...due.filter((t) => t.kind === "treat"));
    // The latest due check; on a tie, a plan step beats the severity follow-up, so the
    // visit is recorded against the step (it satisfies the follow-up too).
    const checks = due.filter((t) => t.kind === "check")
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || (a.step_id ? 1 : 0) - (b.step_id ? 1 : 0));
    if (checks.length) out.push(checks[checks.length - 1]);
  }
  return out.sort((a, b) =>
    Number(b.overdue) - Number(a.overdue) ||
    a.due_date.localeCompare(b.due_date) ||
    (a.kind === b.kind ? 0 : a.kind === "treat" ? -1 : 1));
}

/** The next not-yet-due step of a case (for "next: day 14 check"), or null. */
export function nextUpcomingTodo<T extends CaseTodo>(todos: T[], caseId: string): T | null {
  return todos
    .filter((t) => t.case_id === caseId && !t.done && !t.overdue && !t.due_today)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null;
}
