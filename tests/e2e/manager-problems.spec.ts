import { test, expect, type Page } from "@playwright/test";
import { admin, freshTree, loginAs, th, workerId } from "./helpers";
import { personName } from "../../lib/personName";

/**
 * The crew lead's side of problems (manager account, desktop): find a case from the
 * dashboard, change its severity, close it with a photo; assign a to-do and see it top the
 * worker's /today list.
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
  const { case_id } = await submit(treeId, w, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });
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

test("a problem assigned to a worker: on the list, and its to-dos top their list", async ({ page, browser }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  const { case_id } = await submit(treeId, w, "problem_report", { problem_type: "root_rot", location: ["root"], severity: "1", photo_spot: "https://x/a.jpg" });

  await loginAs(page, "manager");
  await page.goto(`/problems/${case_id}`);
  // Suggested products show by name, photo and shelf hint — not bare register numbers.
  const chips = page.getByTestId("product-chips").first();
  await expect(chips).toContainText("#46 ฟอสอีทิล-อะลูมิเนียม 80%");
  await expect(chips).toContainText("ตรากระรอกแดง");
  await expect(chips.getByTestId("product-thumb").first()).toBeVisible();
  // The whole problem (owner, Dec 2026) — one choice for the case, none per to-do.
  await expect(page.getByRole("combobox", { name: th("assignToLabel") })).toHaveCount(1);
  await page.getByTestId("case-assignee").selectOption(w);
  const { data: u } = await admin.from("users").select("display_name, display_name_en").eq("id", w).single();
  await expect(page.getByText(th("caseAssignedToast", { name: personName(u) }))).toBeVisible();
  await expect.poll(async () => (await admin.from("problem_case_assignments").select("worker_id")
    .eq("case_id", case_id).maybeSingle()).data?.worker_id).toBe(w);
  await page.goto("/problems");
  await expect(page.getByTestId("problem-row").filter({ hasText: treeId }).getByTestId("problem-assignee"))
    .toHaveText(`👤 ${th("assignedToName", { name: personName(u) })}`);

  // The worker on their own phone (a fresh browser context).
  const phone = await (await browser.newContext()).newPage();
  await loginAs(phone, "worker1");
  await expect(phone.getByRole("heading", { name: th("todayAssignedTitle") })).toBeVisible();
  const first = phone.getByTestId("today-problem-todo").first();
  await expect(first).toContainText(treeId);
  await expect(first).toContainText(th("todoAssignedToYou"));
  await phone.context().close();
});

test("problems reported today: a dashboard tile and a 'New today' list, newest first", async ({ page }) => {
  // Farm question (Dec 2026): where does the supervisor see the problems the crew found today?
  const [older, newer] = [await freshTree(), await freshTree()];
  const w = await workerId("worker1");
  await submit(older, w, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "1", photo_spot: "https://x/a.jpg" });
  await submit(newer, w, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/b.jpg" });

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
  const { case_id } = await submit(treeId, w1, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });
  const second = await submit(treeId, w2, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "1", photo_spot: "https://x/b.jpg" });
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

  const { case_id } = await submit(treeId, await workerId("worker1"), "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });
  await page.getByRole("button", { name: th("refreshButton") }).click();
  await expect(page.getByTestId("tree-problems").getByRole("link")).toHaveAttribute("href", `/problems/${case_id}`);
});

test("the case page's Back returns to where it was opened from; opened directly, to the list", async ({ page }) => {
  const treeId = await freshTree();
  const w = await workerId("worker1");
  const { case_id } = await submit(treeId, w, "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });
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
  const { case_id } = await submit(treeId, w, "problem_report", { problem_type: "root_rot", location: ["root"], severity: "1", photo_spot: "https://x/a.jpg" });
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
  const week2 = rows.filter({ hasText: th("dayN", { n: 7 }) }).first();
  await expect(week2).toHaveAttribute("data-done", "false");
  await expect(week2).toHaveClass(/border-warning/);
  // Every done step comes before every open one.
  const done = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-done")));
  expect(done.lastIndexOf("true")).toBeLessThan(done.indexOf("false"));
});

/**
 * Every problem should have someone (owner, Dec 2026: problems open to anyone get
 * neglected). New problems start unassigned; the dashboard and the Problems list show them
 * until a supervisor assigns one or a worker takes it.
 */
test("an unassigned problem: dashboard tile → Unassigned list → assigned → off the list", async ({ page }) => {
  const treeId = await freshTree();
  const { case_id } = await submit(treeId, await workerId("worker1"), "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });

  await loginAs(page, "manager");
  await page.getByTestId("tile-unassigned").getByRole("link").click();
  await expect(page).toHaveURL(/\/problems\?show=unassigned/);
  const row = page.getByTestId("problem-row").filter({ hasText: treeId });
  await expect(row.getByTestId("problem-unassigned")).toBeVisible();

  await row.click();
  await expect(page).toHaveURL(new RegExp(`/problems/${case_id}$`));
  await page.getByTestId("case-assignee").selectOption(await workerId("worker2"));
  await expect.poll(async () => (await admin.from("problem_case_assignments").select("worker_id").eq("case_id", case_id).maybeSingle()).data?.worker_id)
    .toBe(await workerId("worker2"));
  await page.goto("/problems?show=unassigned");
  await expect(page.getByTestId("problem-row").filter({ hasText: treeId })).toHaveCount(0);
});

test("alerts flag a problem nobody is assigned to; assigning it clears the badge", async ({ page }) => {
  const treeId = await freshTree();
  const { case_id } = await submit(treeId, await workerId("worker1"), "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });

  await loginAs(page, "manager");
  await page.goto("/alerts");
  const card = page.getByTestId("alert-card").filter({ hasText: treeId });
  await expect(card.getByTestId("alert-unassigned")).toHaveText(`⚠️ ${th("statUnassignedProblems")}`);
  await card.getByRole("link", { name: th("assignProblemLink") }).click();
  await expect(page).toHaveURL(new RegExp(`/problems/${case_id}$`));
  await page.getByTestId("case-assignee").selectOption(await workerId("worker2"));
  await expect.poll(async () => (await admin.from("problem_case_assignments").select("worker_id").eq("case_id", case_id).maybeSingle()).data?.worker_id)
    .toBe(await workerId("worker2"));

  await page.goto("/alerts");
  await expect(card).toBeVisible();
  await expect(card.getByTestId("alert-unassigned")).toHaveCount(0);
  await expect(card.getByRole("link", { name: th("viewProblemLink") })).toBeVisible();
});

test("a worker takes an unassigned problem on the tree page; nobody else can take it then", async ({ page, browser }) => {
  const treeId = await freshTree();
  const { case_id } = await submit(treeId, await workerId("worker2"), "problem_report", { problem_type: "thrips", location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" });

  await loginAs(page, "worker1");
  // /today nudges: nobody has this tree's problem yet.
  await expect(page.getByTestId("today-problem-tree").filter({ hasText: treeId }).getByTestId("today-unclaimed")).toBeVisible();
  await page.goto(`/tree/${treeId}`);
  const card = page.getByTestId("problem-case");
  await card.getByRole("button", { name: th("claimProblemButton") }).click();
  await expect(page.getByText(th("claimedToast"))).toBeVisible();
  await expect(card.getByTestId("case-owner")).toHaveText(`👤 ${th("todoAssignedToYou")}`);
  await expect(card.getByTestId("claim-problem")).toHaveCount(0);
  expect((await admin.from("problem_case_assignments").select("worker_id").eq("case_id", case_id).single()).data?.worker_id)
    .toBe(await workerId("worker1"));

  // A second worker is too late — the first tap won.
  const other = await (await browser.newContext()).newPage();
  await loginAs(other, "worker2");
  const res = await other.request.post(`/api/problems/${case_id}/claim`);
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe("case_already_assigned");
  await other.goto(`/tree/${treeId}`);
  await expect(other.getByTestId("case-owner")).toContainText(th("assignedToName", { name: "" }).trim());
  await other.context().close();
});

test("who is behind: the dashboard card and the Workers list lead to that worker's overdue problems", async ({ page }) => {
  const treeId = await freshTree();
  const w1 = await workerId("worker1");
  const { case_id } = await submit(treeId, w1, "problem_report", { problem_type: "root_rot", location: ["root"], severity: "2", photo_spot: "https://x/a.jpg" });
  // Reported 10 days ago → its early steps are overdue; worker1 has it.
  const ago = new Date(Date.now() - 10 * 86400_000).toISOString();
  await admin.from("problem_cases").update({ plan_started_at: ago, opened_at: ago }).eq("case_id", case_id);
  await admin.from("problem_case_assignments").insert({ case_id, worker_id: w1, assigned_by: w1 });

  await loginAs(page, "manager");
  await page.locator(`#workers-behind a[href*="worker=${w1}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/problems\\?show=overdue&worker=${w1}`));
  await expect(page.getByTestId("problem-row").filter({ hasText: treeId })).toBeVisible();
  await expect(page.getByTestId("problems-worker-filter")).toHaveValue(w1);

  await page.goto("/workers");
  await expect(page.locator(`table a[href="/problems?worker=${w1}"]`).getByTestId("worker-problem-load")).toContainText("⏰");
});
