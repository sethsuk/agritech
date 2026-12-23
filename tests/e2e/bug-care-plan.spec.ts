import { test, expect, type Page } from "@playwright/test";
import { admin, field, freshTree, go, loginAs, submitTask, th, workerId } from "./helpers";

/**
 * Post-harvest care plan (030) on a phone: a plan 20 days in shows its open steps on the
 * tree page; a worker logs a regular step (and sees supervisor steps locked) and a "still
 * found, sprayed" insect check that comes back in 7 days; a supervisor
 * sets the day-1 health group; the supervisor's tree page can cancel and restart the plan.
 * (The automatic start from a last pick is covered by tests/sql/17_care_plans.sql.)
 */

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

/** Bangkok calendar date `daysAgo` days back, yyyy-mm-dd. */
function bkkDate(daysAgo: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(Date.now() - daysAgo * 86_400_000));
}

async function fakeUploads(page: Page, worker: string) {
  let n = 0;
  await page.route("**/api/upload-photo", (route) =>
    route.fulfill({ json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${worker}/${Date.now()}${n++}.jpg` } }));
}

async function addPhoto(page: Page, label: string) {
  const card = field(page, label);
  const retake = card.getByRole("button", { name: th("photoRetake") });
  const before = await retake.count();
  await card.locator('input[type="file"]').last().setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(retake).toHaveCount(before + 1);
}

/** Open the tree page as if its QR had just been scanned (plan steps start from there). */
async function scanTree(page: Page, treeId: string) {
  await go(page, `/tree/${treeId}`);
  await page.evaluate(([id]) => {
    sessionStorage.setItem("scan", JSON.stringify({ treeId: id, qrValue: `QR_${id}_v1`, scannedAt: new Date(Date.now() - 60_000).toISOString() }));
  }, [treeId]);
  await page.reload();
}

test.describe("post-harvest care plan", () => {
  let treeId: string;
  test.beforeAll(async () => {
    treeId = await freshTree();
    const { data, error } = await admin.rpc("manager_start_care_plan", {
      p_actor: await workerId("manager"), p_type: "post_harvest", p_day0: bkkDate(20), p_tree: treeId,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ started: 1 });
  });

  test("a supervisor logs plan steps; a worker's tree page doesn't show the plan", async ({ page, browser }) => {
    // Workers only report problems and do the problem work they're told to (042).
    const phone = await (await browser.newContext()).newPage();
    await loginAs(phone, "worker1");
    await scanTree(phone, treeId);
    await expect(phone.getByRole("link", { name: new RegExp(th("reportProblemButton")) })).toBeVisible();
    await expect(phone.getByTestId("care-plan")).toHaveCount(0);
    await phone.context().close();

    await loginAs(page, "manager");
    await fakeUploads(page, await workerId("manager"));
    await scanTree(page, treeId);

    const plan = page.getByTestId("care-plan");
    await expect(plan).toContainText(th("planDayN", { n: 20, total: 120 }));
    // PH-02 (day 1–3) is overdue on day 20; PH-07 (day 15–30) is open.
    const ph02 = plan.getByTestId("plan-todo").filter({ hasText: "PH-02" });
    await expect(ph02).toContainText(th("todoOverdue", { n: 17 }));
    await expect(plan.getByTestId("plan-todo").filter({ hasText: "PH-07" })).toBeVisible();

    // PH-07 feeds the tree: its form asks what was used.
    await plan.getByTestId("plan-todo").filter({ hasText: "PH-07" }).click();
    await expect(page.getByTestId("plan-step-header")).toContainText("PH-07");
    await expect(page.getByText("ปุ๋ย/สาร/วัสดุที่ใช้ (ถ้ามี)")).toBeVisible();
    await go(page, `/tree/${treeId}`);

    await ph02.click();
    await expect(page.getByTestId("plan-step-header")).toContainText("PH-02");
    // Pruning is hands-on work (040; owner, Dec 2026): no product picker.
    await expect(page.getByText("รูปงานที่ทำ")).toBeVisible();
    await expect(page.getByText("ปุ๋ย/สาร/วัสดุที่ใช้ (ถ้ามี)")).toHaveCount(0);
    await addPhoto(page, "รูปงานที่ทำ");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    await expect(plan.getByTestId("plan-todo").filter({ hasText: "PH-02" })).toHaveCount(0);
    await expect(plan).toContainText(th("planProgress", { done: 1, total: 15 }));

    // PH-08 repeats: "still found, sprayed" → it leaves the list and comes back in 7 days.
    await plan.getByTestId("plan-todo").filter({ hasText: "PH-08" }).click();
    await field(page, "พบอะไรบ้าง").getByRole("checkbox", { name: "เพลี้ยไฟ" }).click();
    await addPhoto(page, "รูปใบ/ยอดที่ตรวจ");
    await field(page, "ผลการตรวจ").getByRole("radio", { name: /ยังพบ/ }).click();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    await expect(plan.getByTestId("plan-todo").filter({ hasText: "PH-08" })).toHaveCount(0);
    const { data: ph08 } = await admin.from("care_todos").select("repeat_round, done, start_date")
      .eq("tree_id", treeId).eq("step_id", "PH-08").single();
    expect(ph08).toMatchObject({ repeat_round: 1, done: false, start_date: bkkDate(-7) });

    // It's on the supervisor's "My work" list too, by tree. The supervisor-only day-1 health
    // check (PH-01, logged in the next test) is now the most urgent.
    await go(page, "/today");
    await expect(page.getByTestId("today-plan-todo").filter({ hasText: treeId })).toContainText("PH-01");
  });

  test("a supervisor sets the health group, then cancels and restarts the plan", async ({ page }) => {
    await loginAs(page, "manager");
    await fakeUploads(page, await workerId("manager"));
    await scanTree(page, treeId);

    const plan = page.getByTestId("care-plan");
    await plan.getByTestId("plan-todo").filter({ hasText: "PH-01" }).click();
    await field(page, "กลุ่มต้น").getByRole("radio", { name: /C มีโรคปานกลาง/ }).click();
    await addPhoto(page, "รูปต้น");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    await expect(plan).toContainText(th("planGroup", { g: "C" }));

    // Supervisor tree page: cancel, then start again from the same card.
    await go(page, `/trees/${treeId}`);
    const card = page.getByTestId("tree-plans");
    await expect(card.getByTestId("tree-plan")).toContainText(th("planGroup", { g: "C" }));
    await card.getByRole("button", { name: th("planCancelButton") }).click();
    await page.getByRole("dialog").getByRole("button", { name: th("planCancelButton") }).click();
    await expect(card).toContainText(th("planNone"));
    await card.getByRole("button", { name: th("planStartTreeButton") }).click();
    await expect(card.getByTestId("tree-plan")).toContainText(th("planDayN", { n: 0, total: 120 }));
    const { count } = await admin.from("care_plans").select("plan_id", { count: "exact", head: true })
      .eq("tree_id", treeId).eq("outcome", "cancelled");
    expect(count).toBe(1);
  });
  test("a supervisor confirms a worker's \"gone\" on the insect check", async ({ page }) => {
    // Arrange on a fresh tree: plan on day 20, worker1 logs PH-08 "gone" (straight through the RPC).
    const tree = await freshTree();
    const { data: started } = await admin.rpc("manager_start_care_plan", {
      p_actor: await workerId("manager"), p_type: "post_harvest", p_day0: bkkDate(20), p_tree: tree,
    });
    expect(started).toMatchObject({ started: 1 });
    const { data: plan } = await admin.from("care_plans").select("plan_id").eq("tree_id", tree).eq("status", "open").single();
    const now = new Date().toISOString();
    const { data: logged } = await admin.rpc("submit_task_log", { p: {
      tree_id: tree, task_def_id: "care_pest_check_v1", task_type: "care_pest_check", worker_id: await workerId("worker1"),
      plan_id: plan!.plan_id, plan_step_id: "PH-08", submitted_at: now, form_opened_at: now, qr_scanned_at: now,
      qr_value: `QR_${tree}_v1`, validation_status: "passed", validation_flags: [],
      form_data: { found: ["none"], outcome: "clear", photo_check: ["https://example.invalid/p.jpg"] },
    } });
    expect(logged).not.toHaveProperty("error");

    await loginAs(page, "manager");
    // The dashboard's plan tiles and an alert tell the supervisor something is waiting.
    await expect(page.getByTestId("plan-tiles")).toContainText(th("plansShowAwaiting"));
    const { count: alerts } = await admin.from("alerts").select("alert_id", { count: "exact", head: true })
      .eq("tree_id", tree).eq("subtype", "care_step_gone").eq("status", "open");
    expect(alerts).toBe(1);
    await go(page, `/trees/${tree}`);
    const waiting = page.getByTestId("plan-awaiting");
    await expect(waiting).toContainText("PH-08");
    await waiting.getByRole("button", { name: new RegExp(th("planConfirmClear")) }).click();
    await expect(page.getByText(th("planConfirmedToast"))).toBeVisible();
    await expect(waiting).toHaveCount(0);
    const { data: step } = await admin.from("care_todos").select("done, awaiting_confirmation").eq("tree_id", tree).eq("step_id", "PH-08").single();
    expect(step).toMatchObject({ done: true, awaiting_confirmation: false });
    const { data: resolved } = await admin.from("alerts").select("status").eq("tree_id", tree).eq("subtype", "care_step_gone").single();
    expect(resolved?.status).toBe("resolved");
  });
});
