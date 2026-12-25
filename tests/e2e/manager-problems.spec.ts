import { test, expect, type Page } from "@playwright/test";
import { admin, freshTree, loginAs, rpcReportCase, rpcSubmit, th, workerId } from "./helpers";
import { addDays, formatDate, todayBkk } from "@/lib/time";

/**
 * The crew lead's side of problems (manager account, desktop): sort worker reports into
 * problems (042), find a case from the dashboard, change its severity, close it with a photo.
 * Nobody is assigned a problem any more — the supervisor directs the work in person.
 */

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

async function submit(treeId: string, worker: string, type: string, form: object, caseId?: string) {
  const at = new Date().toISOString();
  const { data, error } = await admin.rpc("submit_task_log", {
    p: {
      tree_id: treeId, task_def_id: `${type}_v1`, task_type: type, worker_id: worker, case_id: caseId ?? null,
      submitted_at: at, form_opened_at: at, qr_scanned_at: at, qr_value: `QR_${treeId}_v1`,
      validation_status: "passed", validation_flags: [], form_data: form,
    },
  });
  if (error || data?.error) throw new Error(error?.message ?? data.error);
  return data as { log_id: string; case_id: string };
}

async function fakeUploads(page: Page, owner: string) {
  await page.route("**/api/upload-photo", (route) => route.fulfill({
    json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${owner}/${Date.now()}.jpg` },
  }));
}

test("crew lead closes a problem a worker proposed closing", async ({ page }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  const { case_id } = await rpcReportCase(treeId, w, "thrips");
  await submit(treeId, w, "problem_check", { outcome: "better", severity: "1", photo_check: "https://x/b.jpg", ready_to_close: true }, case_id);

  await loginAs(page, "manager");
  await fakeUploads(page, await workerId("manager"));
  await page.getByTestId("problem-tiles").getByRole("link", { name: new RegExp(th("statReadyToClose")) }).click();
  await expect(page).toHaveURL(/\/problems\?show=ready/);
  await page.getByTestId("problem-row").filter({ hasText: treeId }).click();
  await expect(page.getByText(th("caseReadyBanner"))).toBeVisible();
  await expect(page.getByText(th("photoCompareTitle"), { exact: false })).toBeVisible();

  // Severity 3 — recorded in the case's history.
  await page.getByRole("button", { name: "3", exact: true }).click();
  await expect(page.getByText(th("caseActionDone_set_severity"))).toBeVisible();
  await expect.poll(async () => (await admin.from("problem_case_state").select("severity").eq("case_id", case_id).single()).data?.severity).toBe(3);

  // Close needs a photo; with one, the case closes and its alerts are resolved.
  const close = page.getByRole("button", { name: th("closeCaseButton") });
  await expect(close).toBeDisabled();
  await page.locator('input[type="file"]').setInputFiles({ name: "c.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await close.click();
  await expect(page.getByText(th("caseActionDone_close"))).toBeVisible();
  await expect.poll(async () => (await admin.from("problem_cases").select("status").eq("case_id", case_id).single()).data?.status).toBe("closed");
  const { count } = await admin.from("alerts").select("alert_id", { count: "exact", head: true })
    .eq("tree_id", treeId).in("status", ["open", "reviewed"]);
  expect(count).toBe(0);
  await expect(page.getByRole("button", { name: new RegExp(th("reopenCaseButton")) })).toBeVisible();
});

test("a report nobody has sorted: its alert opens the sorting page; 'no problem found' closes it", async ({ page }) => {
  const treeId = await freshTree();
  const report = await rpcSubmit(treeId, await workerId("worker1"), "problem_report", "problem_report_v1",
    { severity: "3", photo_spot: ["https://x/a.jpg"], note: "ใบไหม้" });

  await loginAs(page, "manager");
  // On the Problems list, under "New reports".
  await page.goto("/problems");
  await expect(page.getByTestId("new-reports").getByTestId("new-report-row").filter({ hasText: treeId })).toBeVisible();
  // The alert (severity 3 → urgent) links to the sorting page.
  await page.goto("/alerts");
  const card = page.getByTestId("alert-card").filter({ hasText: treeId });
  await card.getByTestId("alert-sort-report").click();
  await expect(page).toHaveURL(new RegExp(`/problems/reports/${report.log_id}$`));
  await expect(page.getByTestId("report-card")).toContainText("ใบไหม้");
  await page.getByTestId("sort-no-problem").click();
  await page.getByRole("dialog").getByRole("button", { name: th("sortNoProblem") }).click();
  await expect(page.getByTestId("report-sorted")).toContainText(th("sortedNoProblem"));

  expect((await admin.from("problem_cases").select("case_id").eq("tree_id", treeId)).data).toHaveLength(0);
  expect((await admin.from("problem_report_inbox").select("log_id").eq("log_id", report.log_id)).data).toHaveLength(0);
  const { data: alert } = await admin.from("alerts").select("status, resolution_action_taken").eq("triggered_by_log_id", report.log_id).single();
  expect(alert?.resolution_action_taken).toBe("report_no_problem");
  expect(alert?.status).toBe("resolved");
  await page.goto("/problems");
  await expect(page.getByTestId("new-report-row").filter({ hasText: treeId })).toHaveCount(0);
});

test("the case page: suggested products by name and photo; no assignee anywhere", async ({ page }) => {
  const treeId = await freshTree();
  const { case_id } = await rpcReportCase(treeId, await workerId("worker1"), "root_rot", 1);
  await loginAs(page, "manager");
  await page.goto(`/problems/${case_id}`);
  // Suggested products show by name, photo and shelf hint — not bare register numbers.
  const chips = page.getByTestId("product-chips").first();
  await expect(chips).toContainText("#46 ฟอสอีทิล-อะลูมิเนียม 80%");
  await expect(chips).toContainText("ตรากระรอกแดง");
  await expect(chips.getByTestId("product-thumb").first()).toBeVisible();
  // Assigning problems is gone (farm, Dec 2026): the supervisor directs the work in person.
  await expect(page.getByTestId("case-assignee")).toHaveCount(0);
  // The report it came from is on the timeline, not marked as an added one.
  await expect(page.getByTestId("added-report")).toHaveCount(0);
  await page.goto("/problems");
  await expect(page.getByTestId("problem-row").filter({ hasText: treeId }).getByTestId("problem-assignee")).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByTestId("tile-unassigned")).toHaveCount(0);
  await expect(page.locator("#workers-behind")).toHaveCount(0);
});

test("the Staff page shows each supervisor's problem progress; a number opens their zones' problems", async ({ page }) => {
  const treeId = await freshTree();
  const { case_id } = await rpcReportCase(treeId, await workerId("worker1"), "root_rot", 2);
  // Started 10 days ago → overdue visits in zone Z.
  const ago = new Date(Date.now() - 10 * 86400_000).toISOString();
  await admin.from("problem_cases").update({ plan_started_at: ago, opened_at: ago }).eq("case_id", case_id);
  const { data: z } = await admin.from("zone_problem_progress").select("live, overdue_visits").eq("zone", "Z").eq("side", "L").single();
  expect(z!.live).toBeGreaterThan(0);
  expect(z!.overdue_visits).toBeGreaterThan(0);

  await loginAs(page, "owner");
  await page.goto("/managers");
  await expect(page.getByTestId("farm-progress").getByTestId("staff-progress")).toBeVisible();
  // The seeded supervisor looks after AL, AN, AR, ZL, ZR.
  const { data: sup } = await admin.from("users").select("id, zone_sides").eq("role", "manager").contains("zone_sides", ["ZL"]).limit(1).single();
  const zones = (sup!.zone_sides as string[]).join(",");
  const row = page.getByTestId("staff-progress").filter({ has: page.locator(`a[href="/problems?show=overdue&zones=${zones}"]`) }).first();
  await expect(row).toBeVisible();
  await row.locator(`a[href="/problems?show=overdue&zones=${zones}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/problems\\?show=overdue&zones=${zones}`));
  await expect(page.getByTestId("problems-zones-filter")).toBeVisible();
  await expect(page.getByTestId("problem-row").filter({ hasText: treeId })).toBeVisible();
});

test("the Bloom page: a tree under its stage, ribbon groups under theirs; tapping a stage lists its trees", async ({ page }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  await rpcSubmit(treeId, w, "bloom_log", "bloom_log_v1", {}, -1);
  await loginAs(page, "manager");
  await page.goto("/bloom");
  const side = page.getByTestId("bloom-side-ZL");
  await expect(side).toBeVisible();
  await side.getByTestId("bloom-stage-bloom").click();
  await side.getByTestId("bloom-stage-trees").getByRole("link", { name: treeId }).click();
  await expect(page).toHaveURL(new RegExp(`/trees/${treeId}$`));
});

test("problems reported today: a dashboard tile and a 'New today' list, newest first", async ({ page }) => {
  // Farm question (Dec 2026): where does the supervisor see the problems the crew found today?
  const [older, newer] = [await freshTree(), await freshTree()];
  const w = await workerId("worker1");
  await rpcReportCase(older, w, "thrips", 1);
  await rpcReportCase(newer, w, "thrips", 2);

  await loginAs(page, "manager");
  const tile = page.getByTestId("problem-tiles").getByRole("link", { name: new RegExp(th("statNewProblems")) });
  await tile.click();
  await expect(page).toHaveURL(/\/problems\?show=new/);
  await expect(page.getByRole("tab", { name: new RegExp(th("problemsShow_new")) })).toHaveAttribute("aria-selected", "true");
  const rows = page.getByTestId("problem-row");
  await expect(rows.filter({ hasText: older })).toHaveCount(1);
  const ids = await rows.allTextContents();
  const pos = (t: string) => ids.findIndex((x) => x.includes(t));
  expect(pos(newer)).toBeGreaterThanOrEqual(0);
  expect(pos(newer)).toBeLessThan(pos(older));
});

test("a problem two workers reported: one case, 'reported by 2' on the list, the second report marked", async ({ page }) => {
  const treeId = await freshTree();
  const [w1, w2] = [await workerId("worker1"), await workerId("worker2")];
  const { case_id } = await rpcReportCase(treeId, w1, "thrips", 2);
  const second = await rpcReportCase(treeId, w2, "thrips", 1);
  expect(second.case_id).toBe(case_id);

  await loginAs(page, "manager");
  await page.goto("/problems?show=new");
  const row = page.getByTestId("problem-row").filter({ hasText: treeId });
  await expect(row).toContainText(th("reportedByCount", { n: 2 }));
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/problems/${case_id}`));
  await expect(page.getByTestId("added-report")).toHaveCount(1);
});

test("a problem reported from another phone shows on an already-open tree page", async ({ page }) => {
  // Farm report (AL2-4): the supervisor tree page was cached forever, so a worker's new report
  // never appeared on it. Refresh, coming back to the app, or reopening after 30 s refetches.
  const treeId = await freshTree();
  await loginAs(page, "manager");
  await page.goto(`/trees/${treeId}`);
  await expect(page.getByTestId("tree-problems")).toContainText(th("noProblemsOnTree"));

  const { case_id } = await rpcReportCase(treeId, await workerId("worker1"), "thrips", 2);
  await page.getByRole("button", { name: th("refreshButton") }).click();
  await expect(page.getByTestId("tree-problems").getByRole("link")).toHaveAttribute("href", `/problems/${case_id}`);
});

test("the case page's Back returns to where it was opened from; opened directly, to the list", async ({ page }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  const { case_id } = await rpcReportCase(treeId, w, "thrips", 2);
  await loginAs(page, "manager");

  // From the tree page (farm report: Back went to the problems list instead).
  await page.goto(`/trees/${treeId}`);
  await page.getByTestId("tree-problems").getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/problems/${case_id}$`));
  await page.getByTestId("back-link").click();
  await expect(page).toHaveURL(new RegExp(`/trees/${treeId}$`));

  // A fresh load (shared link): nothing in the app behind it → the problems list.
  await page.goto(`/problems/${case_id}`);
  await page.getByTestId("back-link").click();
  await expect(page).toHaveURL(/\/problems$/);
});

test("the case page lists the plan in step order: done steps first, overdue still red", async ({ page }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  const { case_id } = await rpcReportCase(treeId, w, "root_rot", 1);
  // Week 1 done (day 0); the plan started 10 days ago, so week 2 (day 7) is overdue.
  const at = new Date().toISOString();
  const { data: treat, error } = await admin.rpc("submit_task_log", { p: {
    tree_id: treeId, task_def_id: "problem_treat_v1", task_type: "problem_treat", worker_id: w, case_id, step_id: "root_rot_w1",
    submitted_at: at, form_opened_at: at, qr_scanned_at: at, qr_value: `QR_${treeId}_v1`,
    validation_status: "passed", validation_flags: [], form_data: { product: ["R46"], photo_mix: "https://x/m.jpg" },
  } });
  expect(error).toBeNull();
  expect(treat?.error).toBeUndefined();
  await admin.from("problem_cases").update({ plan_started_at: new Date(Date.now() - 10 * 86400_000).toISOString() }).eq("case_id", case_id);

  await loginAs(page, "manager");
  await page.goto(`/problems/${case_id}`);
  const rows = page.getByTestId("case-todo");
  await expect(rows.first()).toHaveAttribute("data-done", "true");
  await expect(rows.first()).toContainText(th("todoDone"));
  const week2 = rows.filter({ hasText: th("todoDueOn", { date: formatDate(addDays(todayBkk(), -3), "th") }) }).first();
  await expect(week2).toHaveAttribute("data-done", "false");
  await expect(week2).toHaveClass(/border-warning/);
  // Every done step comes before every open one.
  const done = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-done")));
  expect(done.lastIndexOf("true")).toBeLessThan(done.indexOf("false"));
});

