import { test, expect } from "@playwright/test";
import { admin, field, freshTree, loginAs, openTask, QUICK_FORM, QUICK_TASK, rpcSubmit, submitTask, th, workerId } from "./helpers";

// A 1×1 JPEG — enough for the photo picker's compression step.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

test("bug 9 — a worker's new log shows up in the manager's workers view", async ({ page }) => {
  const id = await workerId("worker2");
  const { data: before } = await admin.from("worker_stats").select("logs_total").eq("worker_id", id).single();
  const treeId = await freshTree();

  // A problem report — a worker's own form since 042 (photos + how bad).
  await loginAs(page, "worker2");
  await page.route("**/api/upload-photo", (route) => route.fulfill({
    json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${id}/${Date.now()}.jpg` },
  }));
  await openTask(page, treeId, "problem_report_v1");
  await field(page, "ถ่ายรูปจุดที่มีปัญหา").locator('input[type="file"]').last().setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(field(page, "ถ่ายรูปจุดที่มีปัญหา").getByRole("button", { name: th("photoRetake") })).toHaveCount(1);
  await field(page, "หนักแค่ไหน").getByRole("radio", { name: /1 เล็กน้อย/ }).click();
  await submitTask(page);
  await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));

  await page.context().clearCookies();
  await loginAs(page, "manager");
  await page.goto(`/workers/${id}`);
  await expect(page.getByRole("heading", { name: "Daw Khin" })).toBeVisible();
  const allTime = page.locator("div").filter({ hasText: new RegExp(`^${th("reliabilityAllTime")}`) }).first();
  await expect(allTime).toContainText(String(before!.logs_total + 1));
});

test("bug 13 — worker metrics use plain names with explanations", async ({ page }) => {
  // The page shows no rates for someone with no records, as U Aung is on a fresh database.
  await rpcSubmit(await freshTree(), await workerId("worker1"), "soil_check", QUICK_TASK, QUICK_FORM);
  await loginAs(page, "manager");
  await page.goto("/workers");
  await expect(page.getByText(th("flagRatePrefix")).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("แฟลก")).toHaveCount(0);

  // ^: not seed:demo's "(ทดสอบ) U Aung" on the dev DB
  await page.getByRole("link", { name: /^U Aung/ }).click();
  await page.getByRole("button", { name: new RegExp(th("moreInfo")) }).filter({ visible: true }).first().click();
  await expect(page.locator("[data-infotip-panel]")).toContainText("ระบบตั้งข้อสังเกต");
});
