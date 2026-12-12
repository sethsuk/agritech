import { test, expect } from "@playwright/test";
import { admin, go, loginAs, th } from "./helpers";

/**
 * Zone A map (/map): every active zone A tree is a dot, trees with a live problem case are
 * red, so the crew lead can walk straight to them. Read-only against the dev DB's real
 * zone A (e2e trees live in zone Z, which the map doesn't draw).
 */
test.describe("zone A problem map", () => {
  test("one dot per tree, red per problem tree; reached from Problems; a red dot opens it", async ({ page }) => {
    // The dev DB's zone A may have no live case, and the teardown only cleans zone Z, so add
    // one to the browser's copy of the problems list instead of to the DB.
    const { data: fake } = await admin.from("trees").select("tree_id, zone, side").eq("zone", "A").eq("status", "active").limit(1).single();
    await page.route("**/api/manager/problems", async (route) => {
      const res = await route.fetch();
      const body = await res.json() as { cases: Record<string, unknown>[] };
      body.cases.push({ case_id: "e2e-map-case", tree_id: fake!.tree_id, zone: "A", side: fake!.side, status: "open",
        icon: "🦠", name_th: "ทดสอบ", name_my: "ทดสอบ", name_en: "Test", opened_at: new Date().toISOString(), overdue_count: 0 });
      await route.fulfill({ response: res, json: body });
    });
    const { count: treeCount } = await admin.from("trees").select("tree_id", { count: "exact", head: true })
      .eq("zone", "A").eq("status", "active");
    const { data: live } = await admin.from("problem_case_list").select("tree_id, case_id")
      .eq("zone", "A").in("status", ["open", "ready_to_close"]);
    const { data: activeA } = await admin.from("trees").select("tree_id").eq("zone", "A").eq("status", "active");
    const active = new Set((activeA ?? []).map((t) => t.tree_id));
    const problemTrees = new Set([...(live ?? []).map((c) => c.tree_id).filter((id) => active.has(id)), fake!.tree_id]);

    await loginAs(page, "manager");
    await go(page, "/problems");
    await page.getByTestId("problems-map-link").click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByRole("heading", { name: th("mapTitle") })).toBeVisible();

    const map = page.getByTestId("zone-map");
    await expect(map.locator("circle")).toHaveCount(treeCount ?? 0);
    await expect(map.locator("circle[data-problem]")).toHaveCount(problemTrees.size);
    await expect(page.getByTestId("map-problem-row")).toHaveCount(problemTrees.size);

    await expect(page.getByTestId("map-problem-row").filter({ hasText: fake!.tree_id })).toContainText("ทดสอบ");
    await map.getByRole("link", { name: new RegExp(`^${fake!.tree_id} · `) }).click();
    // One problem opens its case; a tree that already had a real case has two → the tree page.
    const alreadyHadCase = (live ?? []).some((c) => c.tree_id === fake!.tree_id);
    await expect(page).toHaveURL(alreadyHadCase ? new RegExp(`/trees/${fake!.tree_id}$`) : /\/problems\/e2e-map-case$/);
  });
});
