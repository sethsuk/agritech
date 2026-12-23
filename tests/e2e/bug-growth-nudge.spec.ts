import { test, expect } from "@playwright/test";
import { admin, freshTree, go, loginAs, rpcSubmit, th, workerId } from "./helpers";

/**
 * The bloom → harvest guide's nudge (041), on a phone: a tree whose first bloom was 25 days
 * ago with nothing recorded since shows on the supervisor's /today ("My work") under "Go and
 * check" as probably at thinning round 1 — never as overdue — and tapping it opens the tree's
 * guide. (Workers have no /today since 042: the supervisor directs the work.)
 */
test("a tree 25 days after its first bloom is listed to go and check", async ({ page }) => {
  const treeId = await freshTree();
  const boss = await workerId("manager");
  // Own zones are listed first (the dev DB has other nudges): make Z the supervisor's for this test.
  const { data: before } = await admin.from("workers").select("assigned_zones").eq("worker_id", boss).single();
  await admin.from("workers").update({ assigned_zones: ["Z"] }).eq("worker_id", boss);
  try {
    await rpcSubmit(treeId, boss, "bloom_log", "bloom_log_v1", {}, -25 * 86_400);
    await loginAs(page, "manager");
    await go(page, "/today");
    const row = page.getByTestId("today-growth-tree").filter({ hasText: treeId });
    await expect(row).toBeVisible();
    await expect(row).toContainText(th("guideProbably", { stage: "" }).trim());
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}$`));
    await expect(page.getByTestId("growth-tree").getByTestId("growth-probably")).toBeVisible();
  } finally {
    await admin.from("workers").update({ assigned_zones: before?.assigned_zones ?? [] }).eq("worker_id", boss);
  }
});
