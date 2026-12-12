import { bkkDate, todayBkk } from "@/lib/time";
import type { ProblemCaseListRow } from "@/types/database";

/**
 * Reported today (Bangkok day) and not closed — the supervisor's "what did the crew find
 * today?" (farm, Dec 2026). Used by the Problems page's "New today" filter and the
 * dashboard tile that links to it.
 */
export function isNewToday(c: Pick<ProblemCaseListRow, "opened_at" | "status">, today = todayBkk()): boolean {
  return c.status !== "closed" && bkkDate(c.opened_at) === today;
}
