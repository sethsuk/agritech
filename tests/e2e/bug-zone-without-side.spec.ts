import { test, expect } from "@playwright/test";
import { admin, fillQuickTask, loginAs, openTask, QUICK_TASK, submitTask } from "./helpers";

/**
 * A zone without sides (zone D: "D1-1", stored side '' — 028), with no planted date: a worker
 * can open the tree and log a task on it. Uses the e2e zone Z ("Z<row>-<col>").
 */
test("a task is logged on a tree coded without a side letter", async ({ page }) => {
  let treeId = "";
  for (let attempt = 0; attempt < 20 && !treeId; attempt++) {
    const row = 1 + Math.floor(Math.random() * 99);
    const col = 1 + Math.floor(Math.random() * 99);
    const id = `Z${row}-${col}`;
    const { error } = await admin.from("trees").insert({
      tree_id: id, qr_code: `QR_${id}_v1`, lat: 18.75, long: 98.95, zone: "Z", side: "", row_num: row, position: col,
      planted_date: null, variety: "Unspecified", status: "active",
    });
    if (!error) treeId = id;
  }
  expect(treeId).not.toBe("");

  await loginAs(page, "manager"); // the soil check is a supervisor form (042); a sideless zone works the same
  await openTask(page, treeId, QUICK_TASK);
  await fillQuickTask(page);
  await submitTask(page);
  await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));
  const { count } = await admin.from("task_logs").select("log_id", { count: "exact", head: true }).eq("tree_id", treeId);
  expect(count).toBe(1);
});
