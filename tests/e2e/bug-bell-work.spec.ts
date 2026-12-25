import { test, expect } from "@playwright/test";
import { admin, freshTree, go, loginAs, rpcReportCase, rpcSubmit, th, workerId } from "./helpers";
import { addDays, formatDate, todayBkk } from "@/lib/time";

/**
 * The bell shows what needs doing (T-109, farm, Dec 2026: "isn't the bell where I see overdue
 * work?" / "why is there an alert today when the spray is due on the 29th?"): overdue work,
 * then work due today, then reports waiting to be identified. Work with days left stays out.
 */

const DAY = 86_400_000;
const planStarted = (caseId: string, daysAgo: number) =>
  admin.from("problem_cases").update({ plan_started_at: new Date(Date.now() - daysAgo * DAY).toISOString() }).eq("case_id", caseId);

test("the bell: overdue work, then due today, then new reports — and not work with days left", async ({ page }) => {
  const w = await workerId("worker1");
  const [late, today, later, waiting] = [await freshTree(), await freshTree(), await freshTree(), await freshTree()];
  // A first treatment has 3 days' grace: started 5 days ago → its last day was 2 days ago;
  // 3 days ago → today; just now → 3 days left. Mild, so no severity follow-ups of their own.
  await planStarted((await rpcReportCase(late, w, "root_rot", 1)).case_id, 5);
  await planStarted((await rpcReportCase(today, w, "root_rot", 1)).case_id, 3);
  await rpcReportCase(later, w, "root_rot", 1);
  await rpcSubmit(waiting, w, "problem_report", "problem_report_v1", { severity: "3", photo_spot: ["https://x/r.jpg"] });

  await loginAs(page, "manager");
  await go(page, "/alerts");
  const overdue = page.getByTestId("bell-overdue").getByTestId("bell-tree").filter({ hasText: late });
  // Lists show five trees at first; other specs' trees may come before ours.
  const showAll = async (kind: string) => {
    await expect(page.getByTestId(kind)).toBeVisible();
    const more = page.getByTestId(kind).getByRole("button");
    if (await more.count()) await more.click();
  };
  await showAll("bell-overdue");
  await showAll("bell-today");
  await expect(overdue).toContainText(th("todoOverdue", { n: 2 }));
  await expect(overdue).toContainText(th("todoDueOn", { date: formatDate(addDays(todayBkk(), -2), "th") }));
  await expect(page.getByTestId("bell-today").getByTestId("bell-tree").filter({ hasText: today })).toBeVisible();
  await expect(page.getByTestId("bell-tree").filter({ hasText: later })).toHaveCount(0);
  await expect(page.getByTestId("bell-reports").getByTestId("alert-card").filter({ hasText: waiting })).toBeVisible();
  // Identified reports leave no alert behind.
  for (const tree of [late, today, later]) await expect(page.getByTestId("alert-card").filter({ hasText: tree })).toHaveCount(0);

  const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
  expect(await top("bell-overdue")).toBeLessThan(await top("bell-today"));
  expect(await top("bell-today")).toBeLessThan(await top("bell-reports"));

  // "Urgent only" is about alerts; the other tabs are history.
  await page.getByRole("button", { name: th("filterUrgentOnly") }).click();
  await expect(page.getByTestId("bell-overdue")).toHaveCount(0);
  await page.getByRole("button", { name: th("filterUrgentOnly") }).click();
  await showAll("bell-overdue");

  await overdue.click();
  await expect(page).toHaveURL(new RegExp(`/trees/${late}$`));
});

test("an identified report's alert can't be reopened, so it never comes back to the bell", async ({ page }) => {
  const treeId = await freshTree();
  const { log_id } = await rpcReportCase(treeId, await workerId("worker1"), "thrips", 1);
  const alertOf = async () => (await admin.from("alerts").select("alert_id, status").eq("triggered_by_log_id", log_id).single()).data!;
  expect((await alertOf()).status).toBe("resolved");

  await loginAs(page, "manager");
  await go(page, "/alerts?status=resolved");
  const card = page.getByTestId("alert-card").filter({ hasText: treeId });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);

  const res = await page.request.patch("/api/manager/alerts", { data: { alertId: (await alertOf()).alert_id, status: "open" } });
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe("report_already_sorted");
  expect((await alertOf()).status).toBe("resolved");
});
