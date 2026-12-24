import { test, expect } from "@playwright/test";
import type { Request } from "@playwright/test";
import { admin, freshTree, go, loginAs, th } from "./helpers";

const isPrefetch = (r: Request) => r.headers()["next-router-prefetch"] === "1";

test.beforeEach(async ({ page }) => {
  await loginAs(page, "manager");
  await go(page, "/dashboard");
  await expect(page.getByRole("button", { name: th("rangeToday"), exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
});

// Any request at all — not just /api/. `router.replace` refetched the page's server
// payload (`?_rsc=…`) on every tap, which made the filters lag on a phone.
test("bug 5 — switching time range and zone makes no requests of any kind", async ({ page }) => {
  const requests: string[] = [];
  // Link prefetches (production builds fetch a link's page as it scrolls into view) aren't
  // what the filter does — a filter tap itself must make none.
  page.on("request", (r) => { if (!isPrefetch(r)) requests.push(`${r.method()} ${r.url()}`); });

  for (const key of ["rangeToday", "rangeMonth", "rangeYear", "rangeAll", "rangeWeek"] as const) {
    await page.getByRole("button", { name: th(key), exact: true }).click();
    await expect(page.getByRole("button", { name: th(key), exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("button", { name: "AL", exact: true }).click();
  await page.getByRole("button", { name: "AR", exact: true }).click();
  await expect(page).toHaveURL(/zone=AR/);
  await page.getByRole("button", { name: th("filterZoneAll") }).click();
  await expect(page).not.toHaveURL(/zone=/);

  expect(requests).toEqual([]);

  // The URL still holds the view: a reload comes back to it.
  await page.getByRole("button", { name: th("rangeMonth"), exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: th("rangeMonth"), exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("bug 5 — Trees filters are instant and survive opening a tree and going Back", async ({ page }) => {
  await go(page, "/trees");
  await expect(page.getByRole("button", { name: "AL", exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");

  const requests: string[] = [];
  // Link prefetches (production builds fetch a link's page as it scrolls into view) aren't
  // what the filter does — a filter tap itself must make none.
  page.on("request", (r) => { if (!isPrefetch(r)) requests.push(`${r.method()} ${r.url()}`); });
  await page.getByRole("button", { name: "AR", exact: true }).click();
  await expect(page.getByRole("button", { name: "AR", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/trees\?zone=AR/);
  expect(requests).toEqual([]);

  await page.getByRole("link", { name: /AR1-1\b/ }).first().click();
  await expect(page).toHaveURL(/\/trees\/AR1-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/trees\?zone=AR/);
  await expect(page.getByRole("button", { name: "AR", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("bug 6 — tapping ⓘ explains 'trees not checked' and 'sets past harvest window'", async ({ page }) => {
  await page.getByRole("button", { name: new RegExp(`${th("moreInfo")}: ต้นที่ไม่ได้ตรวจ`) }).click();
  await expect(page.locator("[data-infotip-panel]")).toContainText("ไม่มีใครบันทึกงาน");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-infotip-panel]")).toHaveCount(0);

  await page.getByRole("button", { name: `${th("moreInfo")}: ${th("statOverdueSets")}` }).click();
  await expect(page.locator("[data-infotip-panel]")).toContainText("ช่วงเก็บเกี่ยว");
});

test("bug 16 — the Logs and Fruit tiles open the Logs page on the same slice", async ({ page }) => {
  await page.getByRole("button", { name: th("rangeMonth"), exact: true }).click();
  await expect(page).toHaveURL(/range=month/);
  // Zone sprays/watering aren't tree records — the tile says where to find them.
  await expect(page.getByTestId("stat-logs-note")).toHaveText(th("statLogsZoneNote"));
  await page.getByRole("main").getByRole("link", { name: new RegExp(`^${th("statLogsLabel")} \\d`) }).click();
  await expect(page).toHaveURL(/\/logs\?range=month/);
  await expect(page.getByRole("heading", { name: new RegExp(th("logsTitle")) })).toBeVisible();

  await page.goBack();
  await page.getByRole("main").getByRole("link", { name: new RegExp(`^${th("statFruitHarvested")}`) }).click();
  await expect(page).toHaveURL(/\/logs\?range=month.*task=harvest/);
  await expect(page.getByLabel(th("filterTask"), { exact: true })).toHaveValue("harvest");
});

test("the alert tiles open the Alerts page on the dashboard's zone, and it filters by zone", async ({ page }) => {
  const tree = await freshTree(); // zone ZL
  await admin.from("alerts").insert({ tier: "tier_2", category: "farm_health", subtype: "pest_moderate", tree_id: tree });
  await page.reload(); // the snapshot now counts the new alert
  await page.getByRole("button", { name: "ZL", exact: true }).click();
  await page.getByRole("main").getByRole("link", { name: new RegExp(`^${th("statOpenAlerts")}`) }).click();
  await expect(page).toHaveURL(/\/alerts\?zone=ZL$/);
  await expect(page.getByRole("button", { name: "ZL", exact: true })).toHaveAttribute("aria-pressed", "true");
  const cards = page.getByTestId("alert-card");
  await expect(cards.filter({ hasText: tree })).toBeVisible();
  for (const text of await cards.allInnerTexts()) expect(text).toContain("ZL");

  // "All" lifts the filter; the urgent tile carries the zone too.
  await page.getByRole("button", { name: th("filterZoneAll") }).click();
  await expect(page).toHaveURL(/\/alerts$/);
  await page.goBack();
  await page.getByRole("main").getByRole("link", { name: new RegExp(`^${th("statUrgentAlerts")}`) }).click();
  await expect(page).toHaveURL(/\/alerts\?tier=tier_1&zone=ZL$/);
});
