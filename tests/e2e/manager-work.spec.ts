import { test, expect } from "@playwright/test";
import { admin, freshTree, go, loginAs, QUICK_FORM, QUICK_TASK, QUICK_TASK_NAME, rpcSubmit, th, workerId } from "./helpers";

/**
 * Daily work report (/work): per zone, today's watering, zone sprays and tree records, and
 * what is still outstanding. Farm report that started it: "zones D + E were sprayed and
 * logged, but the report doesn't show it" — a spray that treats no case writes no tree log,
 * so no supervisor screen showed it.
 */
test.describe("daily work report", () => {
  test("a zone's watering, a general spray and a tree record all show; the record opens", async ({ page }) => {
    const tree = await freshTree();
    const w1 = await workerId("worker1");
    const log = await rpcSubmit(tree, w1, "soil_check", QUICK_TASK, QUICK_FORM);

    // Today's watering for ZL, and a fungicide spray (treats no case → no tree log).
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
    await admin.from("zone_routine_logs").delete().eq("zone", "Z").eq("side", "L").eq("day", today);
    await admin.from("zone_routine_logs").insert({ zone: "Z", side: "L", routine: "watering", day: today, worker_id: w1, duration_minutes: 45 });
    const { data: spray, error } = await admin.rpc("log_zone_spray", { p: {
      zone: "Z", side: "L", spray_kind: "fungicide", products: [], photo_urls: ["https://example.invalid/mix.jpg"],
      worker_id: w1, sprayed_at: new Date().toISOString(), submission_id: crypto.randomUUID(),
    } });
    expect(error).toBeNull();
    expect((spray as { error?: string }).error).toBeUndefined();

    await loginAs(page, "manager");
    await go(page, "/dashboard");
    // The dashboard's link sums up today's work (done / outstanding).
    await expect(page.getByTestId("dashboard-work-today")).toContainText("✓");
    await page.getByTestId("dashboard-work-link").click();
    await expect(page).toHaveURL(/\/work$/);
    await page.getByRole("button", { name: "ZL", exact: true }).click();
    await expect(page).toHaveURL(/zone=ZL/);

    // The summary card narrows to the zone: watered, at least this record, and who did it.
    const summary = page.getByTestId("work-summary");
    await expect(summary.getByTestId("work-summary-watered")).toContainText("1/1");
    await expect(summary.getByTestId("work-summary-not-watered")).toHaveCount(0);
    await expect(summary.getByTestId("work-summary-workers")).toContainText("💧 1");

    const card = page.getByTestId("work-zone-ZL");
    await expect(card).toContainText(th("workMinutes", { n: 45 }));
    await expect(card.getByTestId("work-spray").first()).toContainText(th("sprayKind_fungicide"));

    // Tree work: the quick task's group opens to the record, which opens its log.
    await card.getByRole("button", { name: new RegExp(QUICK_TASK_NAME.th) }).click();
    await card.getByRole("link", { name: new RegExp(tree) }).click();
    await expect(page).toHaveURL(new RegExp(`/logs/${log.log_id}$`));
  });

  test("the week view counts watered days; ◀ moves to last week", async ({ page }) => {
    await loginAs(page, "manager");
    await go(page, "/work?span=week&zone=ZL");
    const card = page.getByTestId("work-zone-ZL");
    await expect(card).toContainText(new RegExp(th("workWateredDays", { n: "\\d", total: "\\d" })));
    await page.getByRole("button", { name: th("workPrevWeek") }).click();
    await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
    await expect(page.getByRole("button", { name: th("workBackToToday") })).toBeVisible();
  });
  test("a supervisor's tree page names who logged a zone spray and labels their note", async ({ page }) => {
    const tree = await freshTree();
    const w1 = await workerId("worker1");
    const note = "အပင်ရောဂါကာကွယ်ဆေး"; // a Burmese worker's own words, as on prod (Dec 2026)
    const { error } = await admin.rpc("log_zone_spray", { p: {
      zone: "Z", side: "L", spray_kind: "hormone", products: ["none"], photo_urls: ["https://example.invalid/mix.jpg"],
      note, worker_id: w1, sprayed_at: new Date().toISOString(), submission_id: crypto.randomUUID(),
    } });
    expect(error).toBeNull();
    await loginAs(page, "manager");
    await go(page, `/trees/${tree}`);
    const item = page.getByTestId("tree-zone-spray").filter({ hasText: note }).first();
    await expect(item).toContainText(th("amendedBy", { name: "" }).trim());
    await expect(item.getByTestId("tree-zone-spray-note")).toHaveText(`📝 ${th("zoneSprayNote")}: “${note}”`);
  });
});
