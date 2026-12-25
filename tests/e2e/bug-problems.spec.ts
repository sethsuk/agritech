import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { admin, field, freshTree, go, loginAs, openTask, QUICK_TASK, QUICK_TASK_NAME, rpcReportCase, submitTask, th, workerId } from "./helpers";
import { addDays, formatDate, todayBkk } from "@/lib/time";

/**
 * Problems on a phone (042, farm feedback Dec 2026): a worker only REPORTS — photos, how bad,
 * a note — and the tree says it's waiting for the supervisor. The supervisor sorts the report
 * into one or more problems, then directs the work in person; whoever records a treatment or
 * check ticks everyone who did it, and each of them gets the job. Plus the supervisor's
 * zone watering and zone sprays on /today.
 */

// A 1×1 JPEG — enough for the photo picker's compression step.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

/**
 * Photo uploads are answered locally with a URL in the person's own folder (the shape
 * submit-log accepts), so the suite doesn't fill the dev Storage bucket.
 */
async function fakeUploads(page: Page, owner: string) {
  let n = 0; // distinct URLs even when two uploads land in the same millisecond
  await page.route("**/api/upload-photo", (route) =>
    route.fulfill({
      json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${owner}/${Date.now()}${n++}.jpg` },
    }));
}

/**
 * Hold the next uploads open, as on weak signal: each one waits for `finish()` (saved) or
 * `fail()` (server error). Call it after fakeUploads — the newest route handler wins.
 */
async function slowUploads(page: Page, owner: string) {
  const waiting: ((ok: boolean) => void)[] = [];
  await page.route("**/api/upload-photo", async (route) => {
    const ok = await new Promise<boolean>((resolve) => waiting.push(resolve));
    if (!ok) return route.fulfill({ status: 500, json: { error: "server_error" } });
    return route.fulfill({
      json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${owner}/${Date.now()}9.jpg` },
    });
  });
  const settle = async (ok: boolean) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(0); // the upload has reached the server
    waiting.shift()!(ok);
  };
  return { finish: () => settle(true), fail: () => settle(false) };
}

/** Pick a photo without waiting for its upload (see addPhoto, which does). */
async function pickPhoto(page: Page, label: string) {
  await field(page, label).locator('input[type="file"]').last().setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: JPEG });
}

/** Add one photo to a photo field (a multi-photo field's empty slot is its last picker). */
async function addPhoto(page: Page, label: string) {
  const card = field(page, label);
  const retake = card.getByRole("button", { name: th("photoRetake") });
  const before = await retake.count();
  await pickPhoto(page, label);
  await expect(retake).toHaveCount(before + 1);
}

/** Tick "no product" when the treatment form has a product picker (hands-on steps have none, 040). */
async function noProductIfAsked(page: Page) {
  await field(page, "รูปผลิตภัณฑ์และอัตราผสม").waitFor(); // the form has loaded
  const products = field(page, "ผลิตภัณฑ์ที่ใช้");
  if (await products.count()) await products.getByRole("checkbox", { name: "ไม่ใช้ผลิตภัณฑ์" }).click();
}

/** Signed in on a second phone (a fresh browser context), with uploads faked. */
async function phoneAs(browser: Browser, who: "manager" | "worker1" | "worker2", viewport: { width: number; height: number } | null) {
  const ctx = await browser.newContext(viewport ? { viewport, isMobile: true, hasTouch: true } : {});
  const p = await ctx.newPage();
  await loginAs(p, who);
  await fakeUploads(p, await workerId(who));
  return p;
}

const REPORT_PHOTOS = "ถ่ายรูปจุดที่มีปัญหา";
const MIX_PHOTO = "รูปผลิตภัณฑ์และอัตราผสม";
const DOERS = "ใครทำงานนี้";

test.describe("problems", () => {
  test("a worker reports with photos → waiting for the supervisor → sorted into two problems", async ({ page, browser }) => {
    const tree = await freshTree();
    await loginAs(page, "worker1");
    await fakeUploads(page, await workerId("worker1"));

    // The worker's tree page: report a problem — no other forms (supervisors record those).
    await go(page, `/tree/${tree}`);
    await expect(page.getByRole("link", { name: new RegExp(th("reportProblemButton")) })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(QUICK_TASK_NAME.th) })).toHaveCount(0);
    const refused = await page.request.post("/api/start-log", { data: { treeId: tree, taskDefId: QUICK_TASK, qrValue: `QR_${tree}_v1`, qrScannedAt: new Date().toISOString() } });
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error).toBe("staff_only_task");

    // The report: photos (as many as they like), how bad, a note — no diagnosis to pick.
    await openTask(page, tree, "problem_report_v1");
    await expect(field(page, "ปัญหาที่พบ")).toHaveCount(0);
    await addPhoto(page, REPORT_PHOTOS);
    await addPhoto(page, REPORT_PHOTOS);
    await addPhoto(page, REPORT_PHOTOS);
    await field(page, "หนักแค่ไหน").getByRole("radio", { name: /3 รุนแรง/ }).click();
    await field(page, "หมายเหตุ").getByRole("textbox").fill("ใบเหลือง รากดำ");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    await expect(page.getByTestId("report-waiting")).toContainText(th("reportWaitingNote"));
    await expect(page.getByTestId("problem-case")).toHaveCount(0);
    // The saved banner still offers to send the photos to the farm's LINE group.
    await expect(page.getByTestId("share-to-line")).toBeVisible();
    const { data: rep } = await admin.from("problem_report_inbox").select("log_id, severity, form_data").eq("tree_id", tree).single();
    expect(rep?.severity).toBe(3);
    expect((rep?.form_data as { photo_spot: string[] }).photo_spot).toHaveLength(3);
    expect((await admin.from("problem_cases").select("case_id").eq("tree_id", tree)).data).toHaveLength(0);

    // The supervisor: the dashboard tile → the report → two problems.
    const boss = await phoneAs(browser, "manager", page.viewportSize());
    await boss.getByTestId("tile-new-reports").getByRole("link").click();
    await expect(boss).toHaveURL(/\/problems/);
    await boss.getByTestId("new-report-row").filter({ hasText: tree }).click();
    await expect(boss).toHaveURL(new RegExp(`/problems/reports/${rep!.log_id}$`));
    await expect(boss.getByTestId("report-card")).toContainText("ใบเหลือง รากดำ");
    await expect(boss.getByTestId("sort-submit")).toBeDisabled();
    await boss.getByTestId("sort-type-0").selectOption("root_rot");
    // Picking a problem shows its plan and medicine at once (farm, Dec 2026): root rot's day 0
    // is hands-on (says so), day 7 suggests products.
    const rootPlan = boss.getByTestId("sort-row").nth(0).getByTestId("plan-preview-treat");
    // Calendar dates, the to-dos' own (T-109): the first treatment has 3 days' grace.
    await expect(rootPlan.first()).toContainText(th("todoDoBy", { date: formatDate(addDays(todayBkk(), 3), "th") }));
    await expect(rootPlan.nth(1)).toContainText(formatDate(addDays(todayBkk(), 7), "th"));
    await expect(rootPlan.first().getByTestId("step-no-product")).toContainText(th("stepNoProduct"));
    await expect(rootPlan.nth(1).getByTestId("product-chips")).toBeVisible();
    await boss.getByTestId("sort-add-row").click();
    await boss.getByTestId("sort-type-1").selectOption("thrips");
    await boss.getByTestId("sort-sev-1-2").click();
    await boss.getByTestId("sort-submit").click();
    await expect(boss.getByText(th("sortDoneToast", { n: 2 }))).toBeVisible();
    await expect(boss.getByTestId("report-sorted")).toContainText(th("sortedInto", { n: 2 }));
    await expect(boss.getByTestId("report-sorted").getByTestId("plan-preview")).toHaveCount(2);

    const { data: cases } = await admin.from("problem_case_state").select("problem_type_id, severity").eq("tree_id", tree).order("problem_type_id");
    expect(cases).toEqual([{ problem_type_id: "root_rot", severity: 3 }, { problem_type_id: "thrips", severity: 2 }]);
    const { count } = await admin.from("alerts").select("alert_id", { count: "exact", head: true })
      .eq("triggered_by_log_id", rep!.log_id).in("status", ["open", "reviewed"]);
    expect(count).toBe(0);

    // The supervisor's tree page: each problem's next treatment and its medicine.
    await go(boss, `/trees/${tree}`);
    const next = boss.getByTestId("tree-next-treat");
    await expect(next).toHaveCount(2);
    await expect(next.getByTestId("step-no-product")).toHaveCount(1);
    await expect(next.getByTestId("product-chips")).toHaveCount(1);
    // Both can be done today and have days left: "do by …", never "next … on …" (T-108).
    const doBy = th("todoDoBy", { date: "" }).trim(), nextOn = th("nextTodoOn", { date: "" }).trim();
    const problems = boss.getByTestId("tree-problems");
    await expect(next.first()).toContainText(doBy);
    await expect(problems.getByRole("link").first()).toContainText(doBy);
    await expect(problems).not.toContainText(nextOn);
    // Once late, the tree page says how late, like the problems list.
    await admin.from("problem_cases").update({ plan_started_at: new Date(Date.now() - 5 * 86_400_000).toISOString() })
      .eq("tree_id", tree).eq("problem_type_id", "thrips");
    await go(boss, `/trees/${tree}`);
    await expect(problems.getByRole("link").filter({ hasText: "เพลี้ยไฟ" })).toContainText(th("todoOverdue", { n: 2 }));
    await expect(next.filter({ hasText: th("todoOverdue", { n: 2 }) })).toHaveCount(1);
    // "My work": the tree's thrips treatment shows its products too.
    await go(boss, "/today");
    await expect(boss.getByTestId("today-problem-tree").filter({ hasText: tree }).getByTestId("product-chips")).toBeVisible();
    await boss.context().close();

    // Back on the worker's phone: the problems are on the tree, the waiting note is gone.
    await go(page, `/tree/${tree}`);
    await expect(page.getByTestId("problem-case")).toHaveCount(2);
    await expect(page.getByTestId("report-waiting")).toHaveCount(0);
  });

  test("a report can't be sent while a photo is still uploading — the photo used to be lost (T-092)", async ({ page }) => {
    const tree = await freshTree();
    const w1 = await workerId("worker1");
    await loginAs(page, "worker1");
    await fakeUploads(page, w1);
    await openTask(page, tree, "problem_report_v1");
    await field(page, "หนักแค่ไหน").getByRole("radio", { name: /2 / }).click();
    await addPhoto(page, REPORT_PHOTOS); // one photo is enough for the form's own check

    const submit = page.locator('button[type="submit"]');
    const retake = field(page, REPORT_PHOTOS).getByRole("button", { name: th("photoRetake") });
    const uploads = await slowUploads(page, w1);
    await pickPhoto(page, REPORT_PHOTOS);
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveText(th("photoUploadingToast"));

    // Taking the first photo away meanwhile rebuilds the picker: the upload still counts.
    await retake.first().click();
    await expect(retake).toHaveCount(0);
    await expect(submit).toBeDisabled();
    await uploads.finish();
    await expect(retake).toHaveCount(1);
    await expect(submit).toBeEnabled();

    // A failed upload lets go of Submit too, and keeps the photos already there.
    await pickPhoto(page, REPORT_PHOTOS);
    await expect(submit).toBeDisabled();
    await uploads.fail();
    await expect(submit).toBeEnabled();
    await expect(retake).toHaveCount(1);

    // One more, sent as soon as the form allows it: the report has both.
    await pickPhoto(page, REPORT_PHOTOS);
    await expect(submit).toBeDisabled();
    await uploads.finish();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    const { data: rep } = await admin.from("problem_report_inbox").select("form_data").eq("tree_id", tree).single();
    expect((rep?.form_data as { photo_spot: string[] }).photo_spot).toHaveLength(2);
  });

  test("Back while a photo is uploading asks first, and its Save waits for the photo (T-092)", async ({ page }) => {
    const tree = await freshTree();
    const w1 = await workerId("worker1");
    await loginAs(page, "worker1");
    const uploads = await slowUploads(page, w1);
    await openTask(page, tree, "problem_report_v1");
    const back = page.getByRole("button", { name: th("back"), exact: true });
    const save = page.getByRole("dialog").getByRole("button", { name: th("exitFormSave") });

    // Nothing filled in yet, but a photo is on its way: leaving would drop it.
    await pickPhoto(page, REPORT_PHOTOS);
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await back.click();
    await expect(save).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: th("cancelAction") }).click();
    await uploads.finish();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();

    // The form is complete; a second photo is uploading. The dialog's Save must not skip it.
    await field(page, "หนักแค่ไหน").getByRole("radio", { name: /2 / }).click();
    await pickPhoto(page, REPORT_PHOTOS);
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await back.click();
    await save.click();
    await expect(page.getByText(th("photoWaitThenSave"))).toBeVisible();
    await expect(page).toHaveURL(/\/task\/problem_report_v1/);
    expect((await admin.from("task_logs").select("log_id").eq("tree_id", tree)).data).toHaveLength(0);

    await uploads.finish();
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    const { data: rep } = await admin.from("problem_report_inbox").select("form_data").eq("tree_id", tree).single();
    expect((rep?.form_data as { photo_spot: string[] }).photo_spot).toHaveLength(2);
  });

  test("the supervisor records a treatment with everyone who did it → each one gets the job", async ({ page }) => {
    const tree = await freshTree();
    const [w1, w2, boss] = [await workerId("worker1"), await workerId("worker2"), await workerId("manager")];
    const { case_id } = await rpcReportCase(tree, w1, "thrips");
    const jobs = async (id: string) => (await admin.from("worker_jobs").select("jobs_total").eq("worker_id", id).maybeSingle()).data?.jobs_total ?? 0;
    const before = { w1: await jobs(w1), w2: await jobs(w2), boss: await jobs(boss) };

    await loginAs(page, "manager");
    await fakeUploads(page, boss);
    await go(page, `/tree/${tree}`);
    await page.getByTestId("problem-case").getByRole("link", { name: new RegExp(`^${th("todoTreat")}:`) }).click();
    // "Who did it" starts with the recorder ticked; anyone else is a tap away.
    const doers = field(page, DOERS);
    await expect(doers.getByTestId(`doer-${boss}`)).toHaveAttribute("aria-checked", "true");
    for (const w of [w1, w2]) {
      if (!(await doers.getByTestId(`doer-${w}`).count())) await doers.getByTestId("doers-show-all").click();
      await doers.getByTestId(`doer-${w}`).click();
    }
    await expect(doers).toContainText(th("doersPicked", { n: 3 }));
    await noProductIfAsked(page);
    await addPhoto(page, MIX_PHOTO);
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));

    const { data: treat } = await admin.from("problem_case_logs").select("worker_id, form_data").eq("case_id", case_id).eq("task_type", "problem_treat").single();
    expect(treat?.worker_id).toBe(boss);
    expect([...(treat?.form_data as { doers: string[] }).doers].sort()).toEqual([boss, w1, w2].sort());
    expect(await jobs(w1)).toBe(before.w1 + 1);
    expect(await jobs(w2)).toBe(before.w2 + 1);
    expect(await jobs(boss)).toBe(before.boss + 1);

    // The Workers list shows the jobs.
    await go(page, "/workers");
    await expect(page.getByTestId("worker-jobs").first()).toBeVisible();
  });

  test("a worker told to log a check: their tree page shows that problem's work, and the check can propose closing", async ({ page }) => {
    const tree = await freshTree();
    const w1 = await workerId("worker1");
    const { case_id } = await rpcReportCase(tree, w1, "thrips");
    await loginAs(page, "worker1");
    await fakeUploads(page, w1);
    await go(page, `/tree/${tree}`);
    const pcase = page.getByTestId("problem-case");
    await expect(pcase).toContainText("เพลี้ยไฟ");
    // No "take this problem" and no owner: the supervisor directs the work in person.
    await expect(page.getByTestId("claim-problem")).toHaveCount(0);
    await expect(page.getByTestId("case-owner")).toHaveCount(0);

    await pcase.getByRole("link", { name: new RegExp(th("extraCheck")) }).click();
    await expect(field(page, DOERS).getByTestId(`doer-${w1}`)).toHaveAttribute("aria-checked", "true");
    await field(page, "อาการเทียบกับครั้งก่อน").getByRole("radio", { name: /ดีขึ้น/ }).click();
    await field(page, "ความรุนแรงตอนนี้").getByRole("radio", { name: /1 เล็กน้อย/ }).click();
    await addPhoto(page, "รูปจุดที่เป็นตอนนี้");
    await field(page, "ดูหายแล้ว").getByRole("radio", { name: th("yesLabel") }).click();
    await submitTask(page);
    await expect(page.getByText(th("caseWaitingToClose"))).toBeVisible();
    await expect.poll(async () => (await admin.from("problem_cases").select("status").eq("case_id", case_id).single()).data?.status)
      .toBe("ready_to_close");
  });

  test("two problems on a tree: after treating one, the saved banner leads straight to the next", async ({ page }) => {
    // Farm report (Dec 2026): with several problems on AL4-14, every treatment sent the
    // recorder back to hunt for the tree on the list again.
    const tree = await freshTree();
    await rpcReportCase(tree, await workerId("worker1"), ["root_rot", "thrips"]);
    await loginAs(page, "manager");
    await fakeUploads(page, await workerId("manager"));
    await go(page, `/tree/${tree}`);
    await page.getByTestId("problem-case").first().getByRole("link", { name: new RegExp(`^${th("todoTreat")}:`) }).click();
    await noProductIfAsked(page);
    await addPhoto(page, MIX_PHOTO);
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));

    // The other problem's treatment is now the one big tap — no trip back to the list.
    const next = page.getByTestId("saved-next-here");
    await expect(next).toContainText(th("moreWorkHere", { n: 1 }));
    await next.getByRole("link", { name: new RegExp(th("todoTreat")) }).click();
    await noProductIfAsked(page);
    await addPhoto(page, MIX_PHOTO);
    await submitTask(page);
    await expect(page.getByTestId("saved-next-here")).toHaveCount(0);
    await expect(page.getByTestId("saved-next-later")).toContainText(th("noWorkDueHere"));
    const { data: cases } = await admin.from("problem_case_state").select("treat_count").eq("tree_id", tree);
    expect(cases?.map((c) => c.treat_count)).toEqual([1, 1]);
  });

  test("three problems on a tree: one form records the treatments that were done (T-106)", async ({ page }) => {
    // Farm usage (Dec 2026): 53 untreated problems on 19 trees — one form each was too many.
    const tree = await freshTree();
    const boss = await workerId("manager");
    const { case_ids: [spot, pink, thrips] } = await rpcReportCase(tree, await workerId("worker1"), ["leaf_spot", "pink_disease", "thrips"]);
    await loginAs(page, "manager");
    await fakeUploads(page, boss);
    await go(page, `/tree/${tree}`);
    await expect(page.getByTestId("treat-tree")).toContainText(th("treatTreeButton", { n: 3 }));
    await page.getByTestId("treat-tree").click();
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}/treat$`));

    // Nothing is ticked to start with, and saving nothing is refused.
    const item = (step: string) => page.locator(`[data-testid="treat-item"][data-step="${step}"]`);
    const tick = (step: string) => item(step).getByRole("checkbox").first();
    await expect(page.getByTestId("treat-item")).toHaveCount(3);
    await expect(tick("leaf_spot_d0")).toHaveAttribute("aria-checked", "false");
    // Sorted just now: to do now, with a few days before it counts as overdue (T-107).
    await expect(item("leaf_spot_d0")).toContainText(th("todoDoBy", { date: "" }).trim());
    await submitTask(page);
    await expect(page.getByText(th("treatTreePickOne"))).toBeVisible();

    // Two of the three were done. The hands-on one asks for no product; the spray needs one.
    await tick("pink_disease_d0").click();
    await expect(item("pink_disease_d0")).toContainText(th("stepNoProduct"));
    await expect(item("pink_disease_d0").getByTestId("suggested-products")).toHaveCount(0);
    await tick("leaf_spot_d0").click();
    const save = page.getByRole("button", { name: th("treatTreeSave", { n: 2 }) });
    await save.click();
    await expect(item("leaf_spot_d0").getByRole("alert")).toBeVisible();
    await item("leaf_spot_d0").getByRole("checkbox", { name: /#44/ }).click();
    await expect(item("leaf_spot_d0").getByRole("alert")).toHaveCount(0);

    // People and photo once; the entries survive the phone reloading the page.
    await addPhoto(page, MIX_PHOTO);
    page.once("dialog", (d) => d.accept());
    await page.reload();
    await expect(page.getByText(th("draftRestored"))).toBeVisible();
    await expect(field(page, DOERS).getByTestId(`doer-${boss}`)).toHaveAttribute("aria-checked", "true");
    await save.click();
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));

    // One ordinary treatment per problem, each on its own step, sharing the photo.
    const { data: logs } = await admin.from("problem_case_logs").select("case_id, step_id, worker_id, form_data")
      .eq("task_type", "problem_treat").in("case_id", [spot, pink, thrips]).order("step_id");
    expect(logs?.map((l) => [l.case_id, l.step_id, l.worker_id])).toEqual([[spot, "leaf_spot_d0", boss], [pink, "pink_disease_d0", boss]]);
    const [a, b] = logs!.map((l) => l.form_data as Record<string, unknown>);
    expect(a.product).toEqual(["R44"]);
    expect(b).not.toHaveProperty("product");
    expect(a.photo_mix).toBe(b.photo_mix);
    expect(a.doers).toEqual([boss]);

    // The one left is the next tap — and with a single treatment due, the big button is gone.
    await expect(page.getByTestId("saved-next-here")).toContainText(th("moreWorkHere", { n: 1 }));
    await expect(page.getByTestId("treat-tree")).toHaveCount(0);
  });

  test("the whole-tree form: someone else treats one problem meanwhile → nothing is recorded twice (T-106)", async ({ page }) => {
    const tree = await freshTree();
    const [w1, w2] = [await workerId("worker1"), await workerId("worker2")];
    const { case_ids: [pink, base] } = await rpcReportCase(tree, w1, ["pink_disease", "base_rot"]);
    await loginAs(page, "worker1"); // a worker told to do it can use the form too
    await fakeUploads(page, w1);
    await go(page, `/tree/${tree}/treat`);
    for (const step of ["pink_disease_d0", "base_rot_w1"]) {
      await page.locator(`[data-testid="treat-item"][data-step="${step}"]`).getByRole("checkbox").first().click();
    }
    await addPhoto(page, MIX_PHOTO);

    const at = new Date().toISOString();
    const { data: other } = await admin.rpc("submit_task_log", { p: {
      tree_id: tree, task_def_id: "problem_treat_v1", task_type: "problem_treat", worker_id: w2, case_id: pink, step_id: "pink_disease_d0",
      submitted_at: at, form_opened_at: at, qr_scanned_at: at, qr_value: "", validation_status: "passed", validation_flags: [],
      form_data: { doers: [w2], photo_mix: "https://x/mix.jpg" },
    } });
    expect(other.error).toBeUndefined();

    const treats = async () => (await admin.from("problem_case_logs").select("case_id, worker_id")
      .eq("task_type", "problem_treat").in("case_id", [pink, base])).data;
    await page.getByRole("button", { name: th("treatTreeSave", { n: 2 }) }).click();
    await expect(page.getByText(th("err_step_already_done"))).toBeVisible();
    expect(await treats()).toEqual([{ case_id: pink, worker_id: w2 }]); // all or nothing

    // The list drops the one that's done; the rest saves as it stands.
    await page.getByRole("button", { name: th("treatTreeSave", { n: 1 }) }).click();
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    expect(await treats()).toHaveLength(2);

    // Neither form's token can be used on the other's route.
    const start = async (extra: object) => (await (await page.request.post("/api/start-log", {
      data: { treeId: tree, taskDefId: "problem_treat_v1", qrScannedAt: at, ...extra },
    })).json()).logToken as string;
    const blank = { qrValue: null, gpsLat: null, gpsLong: null, formData: {} };
    const wrong = await page.request.post("/api/submit-log", { data: { ...blank, logToken: await start({ wholeTree: true }) } });
    expect((await wrong.json()).error).toBe("token_invalid");
    const swapped = await page.request.post("/api/submit-treatments", { data: {
      ...blank, logToken: await start({ caseId: base }), treatments: [{ caseId: base, stepId: "base_rot_w1", products: [] }],
    } });
    expect((await swapped.json()).error).toBe("token_invalid");
  });

  test("the week-2 treatment shows its shelf products; products combine, 'no product' excludes them", async ({ page }) => {
    const tree = await freshTree();
    const { case_id } = await rpcReportCase(tree, await workerId("worker1"), "root_rot");
    await admin.from("problem_cases").update({ plan_started_at: new Date(Date.now() - 7 * 86400_000).toISOString() }).eq("case_id", case_id);
    await loginAs(page, "manager");
    await fakeUploads(page, await workerId("manager"));
    await go(page, `/tree/${tree}`);
    const chips = page.getByTestId("problem-case").getByTestId("product-chips");
    await expect(chips).toContainText("#46");
    await expect(chips).toContainText("#47");
    await expect(chips).toContainText("ตรากระรอกแดง");
  });

  test("today's zone watering is logged once, by whoever does it", async ({ page }) => {
    // Each device project runs this spec: start from "not watered yet" for zone ZL.
    await admin.from("zone_routine_logs").delete().eq("zone", "Z").eq("side", "L");
    await loginAs(page, "manager");
    await go(page, "/today");
    const zone = page.getByTestId("watering-ZL");
    await zone.getByRole("button", { name: th("logWateringButton") }).click();
    await zone.getByRole("button", { name: "45", exact: true }).click();
    await zone.getByRole("button", { name: th("saveWateringButton") }).click();
    await expect(zone).toContainText("45");
    await expect(zone.getByRole("button", { name: th("logWateringButton") })).toHaveCount(0);

    // A mis-tap can be undone by whoever logged it.
    await zone.getByRole("button", { name: `↩ ${th("undoWateringButton")}`, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: th("undoWateringButton"), exact: true }).click();
    await expect(zone.getByRole("button", { name: th("logWateringButton") })).toBeVisible();
  });

  test("a worker has no /today: they land on the scanner", async ({ page }) => {
    await loginAs(page, "worker1");
    await expect(page).toHaveURL(/\/scan$/);
    await go(page, "/today");
    await expect(page).toHaveURL(/\/scan$/);
    await expect(page.getByTestId("scan-my-logs")).toBeVisible();
  });

  test("a zone's Spray button → root rot spray treats the open case in the zone; undo brings it back", async ({ page }) => {
    // A root-rot case on a fresh tree (its week-1 treatment is due).
    const tree = await freshTree();
    const { case_id: caseId } = await rpcReportCase(tree, await workerId("worker1"), "root_rot", 1);
    const treatDone = async () => (await admin.from("case_todos").select("done").eq("case_id", caseId).eq("step_id", "root_rot_w1").single()).data?.done;
    expect(await treatDone()).toBe(false);

    await loginAs(page, "manager");
    await fakeUploads(page, await workerId("manager"));
    // Like watering: the zone's row → "Spray" → the short form (whole zone), where any number
    // of kinds can be ticked — they're mixed in one tank.
    await go(page, "/today");
    const zone = page.getByTestId("zone-spray-ZL");
    await zone.getByRole("link", { name: th("zoneSprayLogButton"), exact: true }).click();
    await expect(page).toHaveURL(/\/zone-spray\?zone=ZL$/);
    const form = page.getByTestId("zone-spray-form");
    await expect(form.getByRole("button", { name: "ZL", exact: true })).toHaveAttribute("aria-pressed", "true");
    const rootRot = form.getByRole("checkbox", { name: new RegExp(th("sprayKind_root_rot")) });
    const fungicide = form.getByRole("checkbox", { name: new RegExp(th("sprayKind_fungicide")) });
    await rootRot.click();
    await fungicide.click();
    await expect(rootRot).toHaveAttribute("aria-checked", "true");
    await expect(fungicide).toHaveAttribute("aria-checked", "true");
    await expect(form.getByText(th("sprayKindTreatsHint"))).toBeVisible();
    // The ticked kinds' shelf products come first, with what the bottle looks like.
    await expect(form.getByTestId("suggested-products")).toHaveText(th("suggestedForKinds"));
    await expect(form.getByRole("checkbox", { name: /#47/ })).toContainText("ตรากระรอกแดง");
    await expect(form.getByRole("checkbox", { name: /#42/ })).toContainText("กล่องม่วง");
    // Its photo opens full screen to compare with the shelf — without ticking the product.
    await form.getByRole("button", { name: /#47/ }).first().click();
    const zoom = page.getByTestId("photo-zoom");
    await expect(zoom.getByRole("img")).toHaveAttribute("src", "/products/R47.jpg");
    await zoom.getByRole("button", { name: th("productPhotoClose") }).click();
    await expect(zoom).toHaveCount(0);
    await expect(form.getByRole("checkbox", { name: /#47/ })).toHaveAttribute("aria-checked", "false");
    const save = form.getByRole("button", { name: th("submitButton") });
    await expect(save).toBeDisabled(); // the photo of the mix is still required
    await addPhoto(page, th("zoneSprayPhotos"));
    // …and a product ("no product" counts): its treatment logs must pass the treatment form's checks.
    await expect(save).toBeDisabled();
    await form.getByRole("checkbox", { name: /#47/ }).click();
    await expect(save).toBeEnabled();
    // A second photo still uploading holds Submit back, so it isn't left out (T-092).
    const uploads = await slowUploads(page, await workerId("manager"));
    await pickPhoto(page, th("zoneSprayPhotos"));
    await expect(form.locator('button[type="submit"]')).toBeDisabled();
    await uploads.finish();
    await save.click();
    await expect(page).toHaveURL(/\/today$/);
    const { data: spray } = await admin.from("zone_sprays").select("photo_urls").eq("zone", "Z").eq("side", "L")
      .is("voided_at", null).order("sprayed_at", { ascending: false }).limit(1).single();
    expect(spray?.photo_urls).toHaveLength(2);
    await expect.poll(treatDone).toBe(true);
    const { data: treat } = await admin.from("task_logs").select("form_data").eq("case_id", caseId).eq("task_type", "problem_treat").single();
    expect((treat?.form_data as { product: string[] }).product).toEqual(["R47"]);
    await expect(zone).toContainText(th("sprayKind_root_rot"));
    await expect(zone).toContainText(th("sprayKind_fungicide"));
    const item = page.getByTestId("zone-spray-item").filter({ hasText: `ZL` }).first();
    await expect(item).toBeVisible();

    // Undo (same day, own spray): the treatment is voided and the to-do is due again.
    await item.getByRole("button", { name: new RegExp(th("zoneSprayUndo")) }).click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(th("zoneSprayUndo")) }).click();
    await expect(page.getByText(th("zoneSprayUndone"))).toBeVisible();
    await expect.poll(treatDone).toBe(false);
  });
});

test("Burmese on a narrow phone: the long date tag never squeezes the problem's name (T-111)", async ({ page }) => {
  const treeId = await freshTree();
  await rpcReportCase(treeId, await workerId("worker1"), "root_rot", 3);
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAs(page, "manager");
  await page.evaluate(() => localStorage.setItem("app_lang", "my"));

  const check = async (row: Locator, name: Locator) => {
    const badge = row.getByTestId("case-badge");
    await expect(name).toContainText("အမြစ်ပုပ်ရောဂါ");
    await expect(badge).toContainText("နောက်ဆုံးထား");
    // The whole name shows: nothing cut off, and nothing on top of it.
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const [n, b, r] = [(await name.boundingBox())!, (await badge.boundingBox())!, (await row.boundingBox())!];
    expect(b.y >= n.y + n.height || b.x >= n.x + n.width).toBe(true);
    expect(n.width).toBeGreaterThan(150);
    expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width);
  };

  await go(page, `/trees/${treeId}`);
  const card = page.getByTestId("tree-problems").getByRole("link").first();
  await check(card, card.getByTestId("tree-problem-name"));
  await go(page, "/problems?zone=ZL");
  const row = page.getByTestId("problem-row").filter({ hasText: treeId });
  await check(row, row.getByTestId("problem-row-name"));
});
