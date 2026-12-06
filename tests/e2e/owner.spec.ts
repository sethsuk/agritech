import { test, expect } from "@playwright/test";
import { loginAs, loginWith, th } from "./helpers";

// e2e_ prefix: matched and deleted by global-teardown.ts after the run.
const username = `e2e_manager_${Date.now()}`;
const displayName = "E2E Test Manager";
const password = "test1234";

test.describe("manager cannot reach owner-only pages", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "manager");
  });

  test("no Managers nav link, and /managers redirects away", async ({ page }) => {
    await expect(page.getByRole("link", { name: th("navManagers"), exact: true })).toHaveCount(0);

    await page.goto("/managers");
    await expect(page).toHaveURL(/\/dashboard/);
  });
});

test.describe.serial("owner: create, view, and remove a manager", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "owner");
  });

  test("owner sees the Managers nav link and the existing manager", async ({ page }) => {
    await page.getByRole("link", { name: th("navManagers"), exact: true }).click();
    await expect(page).toHaveURL(/\/managers/);
    // exact: the dev DB may also hold seed:demo's test_manager@farm.local
    await expect(page.getByText("manager@farm.local", { exact: true })).toBeVisible();
  });

  test("creates a new manager", async ({ page }) => {
    await page.goto("/managers/new");
    await page.locator('input[type="text"]').first().fill(displayName);
    await page.locator('input[placeholder="manager2"]').fill(username);
    await page.locator('input[type="text"]').nth(2).fill(password);
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText("สร้างบัญชีแล้ว")).toBeVisible();
    await expect(page.getByText(username, { exact: true })).toBeVisible();

    await page.getByRole("link", { name: th("goToManagersList") }).click();
    await expect(page.getByText(displayName)).toBeVisible();
  });

  test("the new manager can log in", async ({ page }) => {
    await loginWith(page, `${username}@farm.local`, password);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("owner deactivates the new manager", async ({ page }) => {
    await page.goto("/managers");
    const row = page.getByTestId("manager-row").filter({ hasText: displayName });
    await row.getByRole("button", { name: th("deactivateManagerButton") }).click();
    await page.getByRole("dialog").getByRole("button", { name: th("deactivateManagerButton") }).click();

    await expect(page.getByText(th("deactivatedManagerToast"))).toBeVisible();
  });

  test("the deactivated manager can no longer log in", async ({ page }) => {
    await loginWith(page, `${username}@farm.local`, password);
    await expect(page.getByText(th("err_account_inactive")).or(page.getByText(th("loginError")))).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("owner reactivates the manager", async ({ page }) => {
    await page.goto("/managers");
    const row = page.getByTestId("manager-row").filter({ hasText: displayName });
    await row.getByRole("button", { name: "♻️ เปิดใช้งานอีกครั้ง" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "♻️ เปิดใช้งานอีกครั้ง" }).click();

    await expect(page.getByText(th("reactivatedManagerToast"))).toBeVisible();
  });
});
