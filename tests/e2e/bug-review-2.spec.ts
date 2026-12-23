import { test, expect } from "@playwright/test";
import { admin, fillQuickTask, freshTree, loginAs, QUICK_TASK, rpcSubmit, submitTask, th, workerId } from "./helpers";

/** Fixes for the second independent review (Dec 2026): scan binding, amend window, alerts. */

test("H1 — Back to an earlier tree doesn't send the other tree's QR value", async ({ page }) => {
  const [treeA, treeB] = [await freshTree(), await freshTree()];
  // A supervisor: the soil check is theirs to record (042); the scan binding is the same for everyone.
  await loginAs(page, "manager");

  for (const id of [treeA, treeB]) {
    await page.goto("/scan");
    await page.getByLabel(th("treeIdLabel")).fill(id);
    await page.getByRole("button", { name: th("scanSearch") }).click();
    await expect(page).toHaveURL(new RegExp(`/tree/${id}$`));
  }
  // History: /scan, /tree/A, /scan, /tree/B — Back twice lands on tree A again.
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/tree/${treeA}$`));

  await page.goto(`/tree/${treeA}/task/${QUICK_TASK}`);
  await page.getByRole("button", { name: th("submitButton") }).waitFor();
  await fillQuickTask(page);
  const request = page.waitForRequest((r) => r.url().endsWith("/api/submit-log") && r.method() === "POST");
  await submitTask(page);
  const body = (await request).postDataJSON();
  // Tree A has no scan any more: "opened without a scan" (null, not flagged — owner's ruling,
  // Dec 2026) — and never tree B's value, which would be a fraud alert.
  expect(body.qrValue).toBeNull();
  expect(typeof body.gpsAccuracy).toBe("number"); // the fix's ± radius goes with it (H4)
});

test("amend window — a worker can't change an earlier day's record; a manager can void it", async ({ page }) => {
  const treeId = await freshTree();
  const { log_id } = await rpcSubmit(treeId, await workerId("worker1"), "watering", "watering_v1", { duration_minutes: 10 }, -2 * 86_400);

  await loginAs(page, "worker1");
  await page.goto(`/my-logs/${log_id}`);
  await expect(page.getByText(th("amendAskManager"))).toBeVisible();
  await expect(page.getByRole("button", { name: th("correctButton") })).toHaveCount(0);
  const refused = await page.request.post(`/api/my-logs/${log_id}/void`, { data: { reason: "e2e" } });
  expect((await refused.json()).error).toBe("correction_window_closed");

  await page.context().clearCookies();
  await loginAs(page, "manager");
  await page.goto(`/logs/${log_id}`);
  await page.getByRole("button", { name: th("voidButton") }).click();
  await page.getByLabel(th("voidReasonLabel")).fill("e2e: logged on the wrong tree");
  await page.getByRole("button", { name: th("voidButton") }).click();
  await expect(page.getByText(th("voidSuccessToast"))).toBeVisible();

  const voidRow = async () => (await admin.from("task_logs").select("worker_id, amended_by")
    .eq("correction_of_log_id", log_id).eq("correction_type", "void").maybeSingle()).data;
  await expect.poll(voidRow).not.toBeNull();
  const row = await voidRow();
  expect(row?.worker_id).toBe(await workerId("worker1")); // still the worker's record
  expect(row?.amended_by).not.toBe(row?.worker_id);       // …voided by the manager
});

test("alerts — an open alert offers Resolve and Dismiss (no 'Seen', owner Dec 2026)", async ({ page }) => {
  const treeId = await freshTree();
  await rpcSubmit(treeId, await workerId("worker1"), "pest_inspection", "pest_inspection_v1", { severity: "severe" });

  await loginAs(page, "manager");
  await page.goto("/alerts");
  const card = page.getByRole("listitem").filter({ hasText: treeId });
  await expect(card.getByRole("button", { name: th("dismissAction") })).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(2); // Resolved + Dismiss
  await card.getByRole("button", { name: th("statusResolved") }).click();
  await expect.poll(async () => (await admin.from("alerts").select("status").eq("tree_id", treeId).single()).data?.status)
    .toBe("resolved");
});

test("H4 — a tree's location is only saved from a precise GPS fix", async ({ page }) => {
  const treeId = await freshTree();
  await loginAs(page, "manager");
  const url = `/api/manager/trees/${treeId}`;
  const imprecise = await page.request.patch(url, { data: { lat: 18.75, long: 98.95, accuracy: 30 } });
  expect(imprecise.status()).toBe(422);
  expect((await imprecise.json()).error).toBe("location_imprecise");

  const precise = await page.request.patch(url, { data: { lat: 18.75, long: 98.95, accuracy: 6 } });
  expect(precise.ok()).toBe(true);
  const { data } = await admin.from("trees").select("location_accuracy_m, location_set_at").eq("tree_id", treeId).single();
  expect(Number(data?.location_accuracy_m)).toBe(6);
  expect(data?.location_set_at).not.toBeNull();
});
