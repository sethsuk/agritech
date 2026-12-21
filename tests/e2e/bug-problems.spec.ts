import { test, expect, type Page } from "@playwright/test";
import { admin, field, fillQuickTask, freshTree, go, loginAs, openTask, QUICK_TASK, rpcSubmit, submitTask, th, workerId } from "./helpers";

/**
 * Problems on a phone (024): report root rot with a photo → it shows on the tree page and on
 * /today → log the plan's day-0 treatment → a follow-up check proposes closing → the case
 * waits for the crew lead. Plus today's zone watering.
 */

// A 1×1 JPEG — enough for the photo picker's compression step.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

/**
 * Photo uploads are answered locally with a URL in the worker's own folder (the shape
 * submit-log accepts), so the suite doesn't fill the dev Storage bucket.
 */
async function fakeUploads(page: Page, worker: string) {
  let n = 0; // distinct URLs even when two uploads land in the same millisecond
  await page.route("**/api/upload-photo", (route) =>
    route.fulfill({
      json: { url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/task-photos/${worker}/${Date.now()}${n++}.jpg` },
    }));
}

/** Add one photo to a photo field (a multi-photo field's empty slot is its last picker). */
async function addPhoto(page: Page, label: string) {
  const card = field(page, label);
  const retake = card.getByRole("button", { name: th("photoRetake") });
  const before = await retake.count();
  await card.locator('input[type="file"]').last().setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(retake).toHaveCount(before + 1);
}

/**
 * Tick "no product" when the treatment form has a product picker. Hands-on steps (040, e.g.
 * root rot day 0) have none; which problem's to-do comes first isn't fixed.
 */
async function noProductIfAsked(page: Page) {
  await field(page, "รูปผลิตภัณฑ์และอัตราผสม").waitFor(); // the form has loaded
  const products = field(page, "ผลิตภัณฑ์ที่ใช้");
  if (await products.count()) await products.getByRole("checkbox", { name: "ไม่ใช้ผลิตภัณฑ์" }).click();
}

test.describe("problems", () => {
  let treeId: string;
  test.beforeAll(async () => { treeId = await freshTree(); });
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "worker1");
    await fakeUploads(page, await workerId("worker1"));
  });

  test("report → to-do → treatment → check proposes closing", async ({ page }) => {
    // Report root rot, severity 2, with the required photo.
    await openTask(page, treeId, "problem_report_v1");
    const problem = field(page, "ปัญหาที่พบ");
    await problem.getByRole("tab", { name: th("problemGroup_disease"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "รากเน่า" }).click();
    await field(page, "พบที่ส่วนไหน").getByRole("checkbox", { name: "ราก", exact: true }).click();
    await field(page, "ความรุนแรง").getByRole("radio", { name: /2 ปานกลาง/ }).click();
    await addPhoto(page, "รูปจุดที่เป็น");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));

    const pcase = page.getByTestId("problem-case");
    await expect(pcase).toContainText("รากเน่า");
    await expect(pcase).toContainText(th("severityLevel", { n: 2 }));

    // The same problem can't be reported twice on this tree.
    await openTask(page, treeId, "problem_report_v1");
    await field(page, "ปัญหาที่พบ").getByRole("tab", { name: th("problemGroup_disease"), exact: true }).click();
    await expect(field(page, "ปัญหาที่พบ").getByRole("checkbox", { name: /รากเน่า/ })).toBeDisabled();

    // The day-0 treatment is on the worker's home list.
    await go(page, "/today");
    const todo = page.getByTestId("today-problem-tree").filter({ hasText: treeId });
    await expect(todo).toContainText(th("todoTreat"));
    // Tapping it opens the tree straight away — no scan needed (owner's ruling, Dec 2026).
    await todo.click();
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}$`));

    // Log it from the tree page: the form names the step. Day 0 is hands-on work (040; owner,
    // Dec 2026): no product picker — the instructions box and a photo of the work.
    await page.getByTestId("problem-case").getByRole("link", { name: new RegExp(`^${th("todoTreat")}:`) }).click();
    await expect(page.getByText("ตรวจราก ความชื้น การระบายน้ำ")).toBeVisible();
    await expect(field(page, "รูปผลิตภัณฑ์และอัตราผสม")).toBeVisible();
    await expect(field(page, "ผลิตภัณฑ์ที่ใช้")).toHaveCount(0);
    await addPhoto(page, "รูปผลิตภัณฑ์และอัตราผสม");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));

    const { data: c } = await admin.from("problem_case_state").select("case_id, treat_count, status")
      .eq("tree_id", treeId).eq("problem_type_id", "root_rot").single();
    expect(c?.treat_count).toBe(1);
    const { data: day0 } = await admin.from("problem_case_logs").select("form_data")
      .eq("case_id", c!.case_id).eq("task_type", "problem_treat").single();
    expect((day0?.form_data as { product?: unknown }).product).toBeUndefined();

    // A week on, the week-2 treatment shows the products to fetch from the shelf (R46, R47)
    // right under its to-do, with the bottle description where the register has one…
    const { data: pc } = await admin.from("problem_cases").select("plan_started_at").eq("case_id", c!.case_id).single();
    await admin.from("problem_cases").update({ plan_started_at: new Date(Date.now() - 7 * 86400_000).toISOString() }).eq("case_id", c!.case_id);
    await go(page, `/tree/${treeId}`);
    const chips = page.getByTestId("problem-case").getByTestId("product-chips");
    await expect(chips).toContainText("#46");
    await expect(chips).toContainText("#47");
    await expect(chips).toContainText("ตรากระรอกแดง");
    // …and its form keeps the picker: two products mixed together + the photo.
    await page.getByTestId("problem-case").getByRole("link", { name: new RegExp(`^${th("todoTreat")}:`) }).click();
    const products = field(page, "ผลิตภัณฑ์ที่ใช้");
    // "Other (write it in the note)" is retired (owner, Dec 2026): only products and "no product".
    await expect(products.getByRole("checkbox", { name: "ไม่ใช้ผลิตภัณฑ์" })).toBeVisible();
    await expect(products.getByRole("checkbox", { name: /อื่น ๆ/ })).toHaveCount(0);
    // "No product" and a product exclude each other; products combine.
    await products.getByRole("checkbox", { name: "ไม่ใช้ผลิตภัณฑ์" }).click();
    await products.getByRole("checkbox", { name: /#46/ }).click();
    await products.getByRole("checkbox", { name: /#47/ }).click();
    await expect(products.getByRole("checkbox", { name: "ไม่ใช้ผลิตภัณฑ์" })).not.toBeChecked();
    await expect(products.getByRole("checkbox", { name: /#46/ })).toBeChecked();
    await expect(products.getByRole("checkbox", { name: /#47/ })).toBeChecked();
    await addPhoto(page, "รูปผลิตภัณฑ์และอัตราผสม");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    const { data: week2 } = await admin.from("problem_case_logs").select("form_data")
      .eq("case_id", c!.case_id).eq("step_id", "root_rot_w2").single();
    expect([...(week2?.form_data as { product: string[] }).product].sort()).toEqual(["R46", "R47"]);
    await admin.from("problem_cases").update({ plan_started_at: pc!.plan_started_at }).eq("case_id", c!.case_id);
    await go(page, `/tree/${treeId}`);

    // An extra check that says it looks recovered: the case waits for the crew lead.
    await page.getByTestId("problem-case").getByRole("link", { name: new RegExp(th("extraCheck")) }).click();
    await field(page, "อาการเทียบกับครั้งก่อน").getByRole("radio", { name: /ดีขึ้น/ }).click();
    await field(page, "ความรุนแรงตอนนี้").getByRole("radio", { name: /1 เล็กน้อย/ }).click();
    await addPhoto(page, "รูปจุดที่เป็นตอนนี้");
    await field(page, "ดูหายแล้ว").getByRole("radio", { name: th("yesLabel") }).click();
    await submitTask(page);
    await expect(page.getByText(th("caseWaitingToClose"))).toBeVisible();
    await expect.poll(async () => (await admin.from("problem_cases").select("status").eq("case_id", c!.case_id).single()).data?.status)
      .toBe("ready_to_close");
    // …and the manager is told.
    const { count } = await admin.from("alerts").select("alert_id", { count: "exact", head: true })
      .eq("tree_id", treeId).eq("subtype", "problem_ready_to_close").eq("status", "open");
    expect(count).toBe(1);
  });

  test("one report, two problems and several photos → two cases", async ({ page }) => {
    const tree = await freshTree();
    await openTask(page, tree, "problem_report_v1");
    const problem = field(page, "ปัญหาที่พบ");
    await problem.getByRole("tab", { name: th("problemGroup_disease"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "รากเน่า" }).click();
    // Picks carry across groups.
    await problem.getByRole("tab", { name: th("problemGroup_pest"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "เพลี้ยไฟ" }).click();
    await expect(problem.getByTestId("problems-picked")).toContainText(th("problemsPicked", { n: 2 }));
    await field(page, "พบที่ส่วนไหน").getByRole("checkbox", { name: "ราก", exact: true }).click();
    await field(page, "ความรุนแรง").getByRole("radio", { name: /3 รุนแรง/ }).click();
    await addPhoto(page, "รูปจุดที่เป็น");
    await addPhoto(page, "รูปจุดที่เป็น");
    await addPhoto(page, "รูปจุดที่เป็น");
    await expect(field(page, "รูปจุดที่เป็น")).toContainText(th("photosCount", { n: 3, max: 4 }));
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));

    await expect(page.getByTestId("problem-case")).toHaveCount(2);
    // The saved banner offers to send the photos to the farm's LINE group.
    await expect(page.getByTestId("share-to-line")).toBeVisible();
    // Review #4: a later, different save on the tree must not offer this old report for LINE.
    await openTask(page, tree, QUICK_TASK);
    await fillQuickTask(page);
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    await expect(page.getByTestId("share-to-line")).toHaveCount(0);
    const { data: cases } = await admin.from("problem_cases").select("problem_type_id, report_log_id").eq("tree_id", tree);
    expect(cases?.map((c) => c.problem_type_id).sort()).toEqual(["root_rot", "thrips"]);
    const { data: logs } = await admin.from("task_logs").select("form_data")
      .in("log_id", cases!.map((c) => c.report_log_id));
    for (const l of logs ?? []) expect((l.form_data as { photo_spot: string[] }).photo_spot).toHaveLength(3);
  });

  test("two problems on a tree: after treating one, the saved banner leads straight to the next", async ({ page }) => {
    // Farm report (Dec 2026): with several problems on AL4-14, every treatment sent the worker
    // back to hunt for the tree on the list again.
    const tree = await freshTree();
    await openTask(page, tree, "problem_report_v1");
    const problem = field(page, "ปัญหาที่พบ");
    await problem.getByRole("tab", { name: th("problemGroup_disease"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "รากเน่า" }).click();
    await problem.getByRole("tab", { name: th("problemGroup_pest"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "เพลี้ยไฟ" }).click();
    await field(page, "พบที่ส่วนไหน").getByRole("checkbox", { name: "ราก", exact: true }).click();
    await field(page, "ความรุนแรง").getByRole("radio", { name: /2 ปานกลาง/ }).click();
    await addPhoto(page, "รูปจุดที่เป็น");
    await submitTask(page);

    const treatFirst = async () => {
      const next = page.getByTestId("saved-next-here");
      await expect(next).toContainText(th("moreWorkHere", { n: 2 }));
      await next.getByRole("link", { name: new RegExp(th("todoTreat")) }).click();
      await noProductIfAsked(page);
      await addPhoto(page, "รูปผลิตภัณฑ์และอัตราผสม");
      await submitTask(page);
      await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    };
    await treatFirst();
    // The other problem's treatment is now the one big tap — no trip back to the list.
    const next = page.getByTestId("saved-next-here");
    await expect(next).toContainText(th("moreWorkHere", { n: 1 }));
    await next.getByRole("link", { name: new RegExp(th("todoTreat")) }).click();
    await noProductIfAsked(page);
    await addPhoto(page, "รูปผลิตภัณฑ์และอัตราผสม");
    await submitTask(page);
    // Nothing left: back to the usual "scan the next tree" — and it says what's next, and when.
    await expect(page.getByTestId("saved-next-here")).toHaveCount(0);
    await expect(page.getByTestId("saved-next-later")).toContainText(th("noWorkDueHere"));
    await expect(page.getByRole("button", { name: th("scanNextTree") })).toBeVisible();
    const { data: cases } = await admin.from("problem_case_state").select("treat_count").eq("tree_id", tree);
    expect(cases?.map((c) => c.treat_count)).toEqual([1, 1]);
  });

  test("/today lists a tree once with all its problems; back after treating one, it's on top", async ({ page }) => {
    // Farm report (Dec 2026, AL4-14 with 4 problems): after treating the first and going
    // back, the tree "disappeared" — its other to-dos were scattered through a long list.
    const tree = await freshTree();
    await openTask(page, tree, "problem_report_v1");
    const problem = field(page, "ปัญหาที่พบ");
    await problem.getByRole("tab", { name: th("problemGroup_disease"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "รากเน่า" }).click();
    await problem.getByRole("tab", { name: th("problemGroup_pest"), exact: true }).click();
    await problem.getByRole("checkbox", { name: "เพลี้ยไฟ" }).click();
    await field(page, "พบที่ส่วนไหน").getByRole("checkbox", { name: "ราก", exact: true }).click();
    await field(page, "ความรุนแรง").getByRole("radio", { name: /2 ปานกลาง/ }).click();
    await addPhoto(page, "รูปจุดที่เป็น");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));

    await go(page, "/today");
    const row = page.getByTestId("today-problem-tree").filter({ hasText: tree });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("รากเน่า");
    await expect(row).toContainText("เพลี้ยไฟ");
    await expect(row).toContainText(th("todayTreeTodoCount", { n: 2 }));
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}$`));

    // Treat one, then the header's Back: to /today (where the tree was opened), not the scanner.
    await page.getByTestId("problem-case").first().getByRole("link", { name: new RegExp(`^${th("todoTreat")}:`) }).click();
    await noProductIfAsked(page);
    await addPhoto(page, "รูปผลิตภัณฑ์และอัตราผสม");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    await page.getByRole("button", { name: th("back"), exact: true }).click();
    await expect(page).toHaveURL(/\/today$/);

    const first = page.getByTestId("today-problem-tree").first();
    await expect(first).toContainText(tree);
    await expect(first).toContainText(th("todayContinueTree"));
    // One problem left on it (the count only shows for two or more).
    await expect(first.getByRole("listitem")).toHaveCount(1);
  });

  test("a problem another worker already reported: added to their case; reporting it twice is refused", async ({ page }) => {
    // Farm (Dec 2026): a worker can't know someone else reported it, so don't refuse them —
    // add their report to the same case. The same person can't report it twice.
    const tree = await freshTree();
    await rpcSubmit(tree, await workerId("worker2"), "problem_report", "problem_report_v1",
      { problem_type: "thrips", location: ["leaf"], severity: "1", photo_spot: "https://x/a.jpg" });

    await openTask(page, tree, "problem_report_v1");
    const problem = field(page, "ปัญหาที่พบ");
    await problem.getByRole("tab", { name: th("problemGroup_pest"), exact: true }).click();
    const thrips = problem.getByRole("checkbox", { name: /เพลี้ยไฟ/ });
    await expect(thrips).toBeEnabled();
    await expect(thrips.getByTestId("problem-reported-by")).toBeVisible();
    await thrips.click();
    await field(page, "พบที่ส่วนไหน").getByRole("checkbox", { name: "ใบ", exact: true }).click();
    await field(page, "ความรุนแรง").getByRole("radio", { name: /3/ }).click();
    await addPhoto(page, "รูปจุดที่เป็น");
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${tree}\\?saved=1$`));
    await expect(page.getByText(th("reportMergedToast", { problems: "" }).trim(), { exact: false })).toBeVisible();

    const { data: cases } = await admin.from("problem_case_state").select("case_id, severity").eq("tree_id", tree);
    expect(cases).toHaveLength(1);
    expect(cases![0].severity).toBe(3); // a higher second report raises it
    const { data: reps } = await admin.from("problem_case_reporters").select("report_count").eq("case_id", cases![0].case_id);
    expect(reps![0].report_count).toBe(2);

    // Now it's mine too: greyed out, with the "log a check" hint.
    await openTask(page, tree, "problem_report_v1");
    await field(page, "ปัญหาที่พบ").getByRole("tab", { name: th("problemGroup_pest"), exact: true }).click();
    const again = field(page, "ปัญหาที่พบ").getByRole("checkbox", { name: /เพลี้ยไฟ/ });
    await expect(again).toBeDisabled();
    await expect(again).toContainText(th("problemReportedByYouShort"));
  });

  test("today's zone watering is logged once, by whoever does it", async ({ page }) => {
    // Each device project runs this spec: start from "not watered yet" for zone ZL.
    await admin.from("zone_routine_logs").delete().eq("zone", "Z").eq("side", "L");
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
  test("a zone's Spray button → root rot spray treats the open case in the zone; undo brings it back", async ({ page }) => {
    // A root-rot case on a fresh tree (its week-1 treatment is due).
    const tree = await freshTree();
    const now = new Date().toISOString();
    const { data: rep } = await admin.rpc("submit_task_log", { p: {
      tree_id: tree, task_def_id: "problem_report_v1", task_type: "problem_report", worker_id: await workerId("worker1"),
      submitted_at: now, form_opened_at: now, qr_scanned_at: now, qr_value: `QR_${tree}_v1`,
      validation_status: "passed", validation_flags: [],
      form_data: { problem_type: "root_rot", location: ["root"], severity: "1", photo_spot: "https://example.invalid/p.jpg" },
    } });
    const caseId = (rep as { case_id: string }).case_id;
    const treatDone = async () => (await admin.from("case_todos").select("done").eq("case_id", caseId).eq("step_id", "root_rot_w1").single()).data?.done;
    expect(await treatDone()).toBe(false);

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
    await save.click();
    await expect(page).toHaveURL(/\/today$/);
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
