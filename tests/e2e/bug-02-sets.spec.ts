import { test, expect, type Page } from "@playwright/test";
import { admin, field, freshTree, go, loginAs, openTask, setNumber, submitTask, th, workerId } from "./helpers";

/**
 * The bloom → harvest guide (041) and Bug 2 (harvests are a subset of what was counted,
 * with losses accounted for), on a phone: the first bloom once per season, "I did this" on a
 * stage, ribbons after the last thinning (one group per colour, in the farm's order),
 * recounts, a supervisor's approval, harvests and the last pick.
 */

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

async function fakeUploads(page: Page) {
  let n = 0;
  const folder = await workerId("manager"); // photos must be in the recorder's own folder
  await page.route("**/api/upload-photo", (route) =>
    route.fulfill({ json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${folder}/${Date.now()}${n++}.jpg` } }));
}

test.describe.serial("first bloom → stages → ribbons → fruit count → harvest", () => {
  let treeId: string;

  test.beforeAll(async () => { treeId = await freshTree(); });
  // Bloom, ribbons, fruit counts and harvests are recorded by a supervisor (042).
  test.beforeEach(async ({ page }) => { await loginAs(page, "manager"); });

  const redSet = async () => {
    const { data } = await admin.from("set_state").select("*").eq("tree_id", treeId).eq("color", "red").is("closed_at", null).maybeSingle();
    return data;
  };
  const pickRed = (page: Page) => field(page, "เลือกชุด (สีเชือก)").getByRole("radio", { name: /แดง/ }).click();

  test("harvest and fruit count are unavailable before any ribbons are tied", async ({ page }) => {
    await go(page, `/tree/${treeId}`);
    await expect(page.getByText(th("needsOpenSet")).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /บันทึกการเก็บเกี่ยว/ })).toHaveCount(0);
    await expect(page.getByText(th("guideNoBloom"))).toBeVisible();
  });

  test("record the season's first bloom (photo only), once", async ({ page }) => {
    await fakeUploads(page);
    await go(page, `/tree/${treeId}`);
    await page.getByRole("link", { name: th("guideRecordBloom") }).click();
    await page.getByRole("button", { name: th("submitButton") }).waitFor();
    await field(page, "รูปดอกที่บาน").locator('input[type="file"]').last()
      .setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: JPEG });
    await expect(field(page, "รูปดอกที่บาน").getByRole("button", { name: th("photoRetake") })).toHaveCount(1);
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));
    await expect(page.getByText(th("guideNoBloom"))).toHaveCount(0);
    await expect(page.getByRole("link", { name: th("guideRecordBloom") })).toHaveCount(0);
    // No group yet: the bloom ties no ribbon.
    const { count } = await admin.from("sets").select("set_id", { count: "exact", head: true }).eq("tree_id", treeId);
    expect(count).toBe(0);
  });

  test("pick what the tree looks like, read what to do, and record it", async ({ page }) => {
    await go(page, `/tree/${treeId}`);
    await page.getByTestId("growth-tree").getByRole("link", { name: th("guideWhatNow") }).click();
    await page.getByTestId("stage-thinning_1").click();
    await expect(page.getByTestId("stage-detail")).toBeVisible();
    await expect(page.getByText(th("stageTodo"))).toBeVisible();
    await page.getByTestId("stage-did-this").click();
    await expect(page.getByTestId("stage-header")).toBeVisible();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));
    const { data } = await admin.from("task_logs").select("stage_id").eq("tree_id", treeId).eq("task_type", "stage_check");
    expect(data).toEqual([{ stage_id: "thinning_1" }]);
  });

  test("after the last thinning, ribbons red 30 + yellow 12 make two groups, red first", async ({ page }) => {
    await go(page, `/tree/${treeId}/stage`);
    await page.getByTestId("stage-last_thinning").click();
    await page.getByRole("link", { name: th("stageTieRibbons") }).click();
    const counts = field(page, "จำนวนผลของแต่ละสี");
    await counts.getByRole("spinbutton", { name: "แดง (รุ่น 1)" }).fill("30");
    await counts.getByRole("spinbutton", { name: "เหลือง (รุ่น 2)" }).fill("12");
    await counts.getByRole("spinbutton", { name: "เหลือง (รุ่น 2)" }).blur();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));
    const groups = page.getByTestId("growth-group");
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).toContainText(th("setRemaining", { n: 30 }));
    await expect(groups.nth(1)).toContainText(th("setRemaining", { n: 12 }));
    await expect(page.getByTestId("growth-tree")).toHaveCount(0);
  });

  test("a fruit count higher than what's left is rejected, naming the limit", async ({ page }) => {
    const set = await redSet();
    // Opened from the red group's card: the group is preselected.
    await openTask(page, treeId, `fruit_count_v1?set=${set.set_id}`);
    await expect(field(page, "เลือกชุด (สีเชือก)").getByRole("radio", { name: /แดง/ })).toBeChecked();
    await setNumber(page, "จำนวนผลที่เหลือบนต้น", 31);
    await submitTask(page);
    await expect(page.getByRole("alert").filter({ hasText: "30" })).toBeVisible();
    await expect(page).toHaveURL(/fruit_count_v1/);
  });

  test("a fruit count of 12 records 18 lost", async ({ page }) => {
    await openTask(page, treeId, "fruit_count_v1");
    await pickRed(page);
    await setNumber(page, "จำนวนผลที่เหลือบนต้น", 12);
    await submitTask(page);
    await expect(page.getByTestId("growth-group").first()).toContainText(th("setRemaining", { n: 12 }));
  });

  test("a supervisor approves the red group's harvest", async ({ page }) => {
    await loginAs(page, "manager");
    const set = await redSet();
    await go(page, `/tree/${treeId}/stage?set=${set.set_id}`);
    await page.getByTestId("stage-mature").click();
    await page.getByTestId("stage-approval").getByRole("button", { name: new RegExp(th("stageApprove")) }).click();
    await expect(page.getByText(th("savedToast"))).toBeVisible();
    const { data } = await admin.from("set_actions").select("action").eq("set_id", set.set_id);
    expect(data).toEqual([{ action: "approve_harvest" }]);
  });

  test("harvesting 7 leaves 5", async ({ page }) => {
    await openTask(page, treeId, "harvest_log_v1");
    await pickRed(page);
    const grades = field(page, "จำนวนผลตามเกรด");
    await grades.getByRole("spinbutton", { name: "A" }).fill("5");
    await grades.getByRole("spinbutton", { name: "B" }).fill("2");
    await grades.getByRole("spinbutton", { name: "B" }).blur();
    await submitTask(page);
    await expect(page.getByTestId("growth-group").first()).toContainText(th("setRemaining", { n: 5 }));
  });

  test("over-harvesting is saved but flagged, alerts the manager, and closes the group", async ({ page }) => {
    await openTask(page, treeId, "harvest_log_v1");
    await pickRed(page);
    const a = field(page, "จำนวนผลตามเกรด").getByRole("spinbutton", { name: "A" });
    await a.fill("9");
    await a.blur();
    await submitTask(page);
    await expect(page.getByText(th("submitFlagged"))).toBeVisible();

    expect(await redSet()).toBeNull();
    const { data: alerts } = await admin.from("alerts").select("subtype, status").eq("tree_id", treeId);
    expect(alerts).toContainEqual({ subtype: "harvest_exceeds_set", status: "open" });
  });

  test("voiding the over-harvest reopens the group with 5 left again", async ({ page }) => {
    await go(page, "/my-logs");
    await page.locator("main li a").filter({ hasText: treeId }).first().click();
    await page.getByRole("button", { name: th("voidButton") }).click();
    await page.getByLabel(th("voidReasonLabel")).fill("e2e: miscounted");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText(th("voidSuccessToast"))).toBeVisible();

    expect((await redSet())?.remaining).toBe(5);
    const { data: alerts } = await admin.from("alerts").select("subtype, status").eq("tree_id", treeId);
    expect(alerts).toContainEqual({ subtype: "harvest_exceeds_set", status: "dismissed" });
  });

  test("the last pick closes red and counts the rest as lost; yellow carries on", async ({ page }) => {
    await openTask(page, treeId, "harvest_log_v1");
    await pickRed(page);
    const a = field(page, "จำนวนผลตามเกรด").getByRole("spinbutton", { name: "A" });
    await a.fill("3");
    await a.blur();
    await field(page, "เก็บครั้งสุดท้ายของชุดนี้").getByRole("radio", { name: new RegExp(th("yesLabel")) }).click();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}(\\?saved=1)?$`));

    const { data: set } = await admin.from("set_state").select("*").eq("tree_id", treeId).eq("color", "red").single();
    expect(set.close_reason).toBe("final_pick");
    expect(set.harvested_total).toBe(10);
    expect(set.lost).toBe(20);
    await expect(page.getByTestId("growth-group")).toHaveCount(1);
    await expect(page.getByTestId("growth-group")).toContainText(th("setRemaining", { n: 12 }));
  });
});
