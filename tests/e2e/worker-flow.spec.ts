import { test, expect } from "@playwright/test";
import { fillQuickTask, loginAs, QUICK_TASK, QUICK_TASK_NAME, setNumber, th } from "./helpers";

const TREE_ID = "AL5-5";

// Field work by a supervisor (042: a worker only reports problems and records the problem
// work they're told to; bug-problems covers that). AL5-5 is in the dummy supervisor's zones.
test.describe.serial("field submission, correction, and void flow", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "manager");
  });

  test("scan → pick a task → submit", async ({ page }) => {
    await page.goto("/scan");
    await page.getByLabel(th("treeIdLabel")).fill(TREE_ID);
    await page.getByRole("button", { name: th("scanSearch") }).click();

    await expect(page).toHaveURL(new RegExp(`/tree/${TREE_ID}`));
    await page.getByRole("link", { name: QUICK_TASK_NAME.th }).click();

    await expect(page).toHaveURL(new RegExp(`/tree/${TREE_ID}/task/${QUICK_TASK}`));
    await fillQuickTask(page, 40);
    await page.getByRole("button", { name: th("submitButton") }).click();

    await expect(page.getByText(th("savedBannerTitle")).or(page.getByText(th("submitFlagged")).first())).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/tree/${TREE_ID}(\\?saved=1)?$`));
  });

  test("a tree ID typed on /today opens that tree", async ({ page }) => {
    await page.goto("/today");
    await page.getByLabel(th("treeIdLabel")).fill(TREE_ID.toLowerCase());
    await page.getByRole("button", { name: th("scanSearch") }).click();
    await expect(page).toHaveURL(new RegExp(`/tree/${TREE_ID}$`));
  });

  test("submitted log appears in my-logs with the right value", async ({ page }) => {
    await page.goto("/my-logs");
    const firstEntry = page.locator("main li a").first();
    await expect(firstEntry).toContainText(QUICK_TASK_NAME.th);
    await expect(firstEntry).toContainText(TREE_ID);
    await firstEntry.click();

    await expect(page).toHaveURL(/\/my-logs\/.+/);
    // Field label in the worker's language — raw keys like "moisture_pct" used to show.
    await expect(page.getByText("ความชื้น (%)")).toBeVisible();
    await expect(page.getByText("moisture_pct")).toHaveCount(0);
    await expect(page.getByText("40", { exact: true })).toBeVisible();
  });

  test("correcting the log updates the value and shows a corrected badge", async ({ page }) => {
    await page.goto("/my-logs");
    await page.locator("main li a").first().click();

    await page.getByRole("button", { name: th("correctButton") }).click();
    await setNumber(page, "ความชื้น (%)", 50);
    await page.getByLabel(th("correctReasonLabel")).fill("e2e correction test");
    await page.getByRole("button", { name: th("saveCorrectionButton") }).click();

    await expect(page.getByText(th("correctionSuccessToast"))).toBeVisible();
    await expect(page.getByText("50", { exact: true })).toBeVisible();

    await page.goto("/my-logs");
    await expect(page.locator("main li a").first()).toContainText(th("correctedBadge"));
  });

  test("voiding the log shows a voided badge and hides the action buttons", async ({ page }) => {
    await page.goto("/my-logs");
    await page.locator("main li a").first().click();

    await page.getByRole("button", { name: th("voidButton") }).click();
    // Reason is required — shown inline, not just as a toast.
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("alert").filter({ hasText: th("reasonRequiredError") })).toBeVisible();

    await page.getByLabel(th("voidReasonLabel")).fill("e2e void test");
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText(th("voidSuccessToast"))).toBeVisible();
    await expect(page.getByRole("button", { name: th("correctButton") })).toHaveCount(0);

    await page.goto("/my-logs");
    await expect(page.locator("main li a").first()).toContainText(th("voidedBadge"));
  });
});
