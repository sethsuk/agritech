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
  await page.getByRole("link", { name: th("supervisorDashboardLink") }).click();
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
