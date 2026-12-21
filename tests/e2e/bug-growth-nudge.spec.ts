import { test, expect } from "@playwright/test";
import { admin, createE2EWorker, freshTree, loginWith, rpcSubmit, th } from "./helpers";

/**
 * The bloom → harvest guide's nudge (041), on a phone: a tree whose first bloom was 25 days
 * ago with nothing recorded since shows on /today under "Go and check" as probably at
 * thinning round 1 — never as overdue — and tapping it opens the tree's guide.
 */
test("a tree 25 days after its first bloom is listed to go and check", async ({ page }) => {
  const treeId = await freshTree();
  // A worker whose own zone is Z: own zones are listed first (the dev DB has other nudges).
  const w = await createE2EWorker();
  await admin.from("workers").update({ assigned_zones: ["Z"] }).eq("worker_id", w.id);
  await rpcSubmit(treeId, w.id, "bloom_log", "bloom_log_v1", {}, -25 * 86_400);
  await loginWith(page, w.username, w.pin);
  await expect(page).toHaveURL(/\/today/); // a worker lands on /today
  const row = page.getByTestId("today-growth-tree").filter({ hasText: treeId });
  await expect(row).toBeVisible();
  await expect(row).toContainText(th("guideProbably", { stage: "" }).trim());
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/tree/${treeId}$`));
  await expect(page.getByTestId("growth-tree").getByTestId("growth-probably")).toBeVisible();
});
