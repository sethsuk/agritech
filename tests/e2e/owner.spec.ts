import { test, expect } from "@playwright/test";
import { admin, loginAs, loginWith, th } from "./helpers";

// e2e_ prefix: matched and deleted by global-teardown.ts after the run.
const username = `e2e_manager_${Date.now()}`;
const displayName = "E2E Test Manager";
const password = "test1234";
// The supervisor's field-work row: deactivating also hides them from assign pickers (workers.active).
const fieldWorkActive = async () => {
  const { data: u } = await admin.from("users").select("id").eq("display_name", displayName).single();
  return (await admin.from("workers").select("active").eq("worker_id", u!.id).single()).data?.active;
};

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
    await page.locator("#mgr-name").fill(displayName);
    await page.locator("#mgr-username").fill(username);
    await page.locator("#mgr-password").fill(password);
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
    // The row shows their work stats; Deactivate lives inside Edit, not on the row.
    await expect(row.getByTestId("worker-stats").or(row.getByText(th("noDataYet")))).toBeVisible();
    await expect(row.getByRole("button", { name: th("deactivateManagerButton") })).toHaveCount(0);
    await row.getByTestId("staff-edit").click();
    await row.getByRole("button", { name: th("deactivateManagerButton") }).click();
    await page.getByRole("dialog").getByRole("button", { name: th("deactivateManagerButton") }).click();

    await expect(page.getByText(th("deactivatedManagerToast"))).toBeVisible();
    await expect.poll(fieldWorkActive).toBe(false);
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
    await expect.poll(fieldWorkActive).toBe(true);
  });
});
