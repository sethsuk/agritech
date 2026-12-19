import { test, expect } from "@playwright/test";
import { admin, fillQuickTask, freshTree, loginAs, openTask, QUICK_TASK, submitTask, th, workerId } from "./helpers";

/** A supervisor (the `manager` role) is a worker who also gets the supervisor screens. */
test("a supervisor can log field work and moves between both home screens", async ({ page }) => {
  const treeId = await freshTree();
  await loginAs(page, "manager");
  await expect(page).toHaveURL(/\/dashboard/);

  // From the supervisor dashboard to the worker home, and back.
  await page.getByRole("link", { name: th("myWorkLink") }).click();
  await expect(page).toHaveURL(/\/today/);
  await page.locator("main").getByRole("link", { name: th("supervisorDashboardLink") }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  // The app name + their name in the header lead back too (owner request).
  await page.getByRole("link", { name: th("myWorkLink") }).click();
  await expect(page.getByTestId("header-dashboard-link")).toContainText(th("appName"));
  await page.getByTestId("header-dashboard-link").click();
  await expect(page).toHaveURL(/\/dashboard/);

  // Logs a task on a tree, like a worker.
  await openTask(page, treeId, QUICK_TASK);
  await fillQuickTask(page);
  await submitTask(page);
  await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));
  const me = await workerId("manager");
  const { count } = await admin.from("task_logs").select("log_id", { count: "exact", head: true })
    .eq("tree_id", treeId).eq("worker_id", me);
  expect(count).toBe(1);

  // And sees it under "my logs".
  await page.goto("/my-logs");
  await expect(page.locator("main li a").filter({ hasText: treeId }).first()).toBeVisible();
});

/** Staff accounts have a workers row too (027) — a supervisor must still not manage them. */
test("a supervisor can't reset the owner's PIN or deactivate another supervisor", async ({ page }) => {
  await loginAs(page, "manager");
  const owner = await workerId("owner");
  const me = await workerId("manager");
  for (const target of [owner, me]) {
    for (const body of [{ pin: "4826" }, { active: false }]) {
      const res = await page.request.patch(`/api/manager/workers/${target}`, { data: body });
      expect(res.status()).toBe(404);
    }
  }
  // Workers can still be managed.
  const w = await workerId("worker1");
  const { data: row } = await admin.from("workers").select("language").eq("worker_id", w).single();
  const res = await page.request.patch(`/api/manager/workers/${w}`, { data: { language: row!.language } });
  expect(res.status()).toBe(200);
});

test("a worker's header name is not a link to the supervisor dashboard", async ({ page }) => {
  await loginAs(page, "worker1");
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
  await expect(page.getByTestId("header-dashboard-link")).toHaveCount(0);
});

/**
 * Farm report (Dec 2026): the header's 🌳 logo and bare 👷 "My work" icon looked like the
 * bottom bar's Trees and Workers tabs. Now: the app's durian logo (→ overview), a labelled
 * "My work", and on phones one compact language button so the row still fits.
 */
test("supervisor header on a phone: durian logo, labelled My work, compact language menu", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await loginAs(page, "manager");
  await expect(page).toHaveURL(/\/dashboard/);
  const nav = page.locator("nav").first();
  await expect(nav.getByRole("link", { name: th("myWorkLink") })).toBeVisible();
  await expect(nav.locator('img[src="/icon.svg"]')).toBeVisible();
  // The three pills are desktop-only; one language button instead, and nothing overflows.
  await expect(nav.getByRole("button", { name: "EN", exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await nav.getByRole("button", { name: new RegExp(th("languageMenuLabel")) }).click();
  await page.getByRole("menuitemradio", { name: "EN" }).click();
  await expect(nav.getByRole("link", { name: "My work" })).toBeVisible();
  await page.getByRole("button", { name: /Language/ }).click();
  await page.getByRole("menuitemradio", { name: "ไทย" }).click();
  await expect(nav.getByRole("link", { name: th("myWorkLink") })).toBeVisible();

  // The logo leads to the overview from anywhere.
  await page.goto("/trees");
  await nav.getByRole("link", { name: th("navOverview") }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
