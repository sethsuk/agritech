import { test, expect } from "@playwright/test";
import { admin, createE2EWorker, freshTree, go, loginAs, th, workerId } from "./helpers";

/**
 * The staff hierarchy (owner, Dec 2026): owner → admin → supervisor → team.
 * The dummy supervisor (manager@farm.local) looks after AL/AN/AR + the e2e zone ZL/ZR
 * (scripts/seed-users.ts); zone side ZN is outside it. admin@farm.local sees the whole farm.
 */

/** A fresh tree in the e2e zone on side N — outside the dummy supervisor's zones. */
async function freshTreeZN(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = 1 + Math.floor(Math.random() * 99);
    const col = 1 + Math.floor(Math.random() * 99);
    const treeId = `ZN${row}-${col}`;
    const { error } = await admin.from("trees").insert({
      tree_id: treeId, qr_code: `QR_${treeId}_v1`, lat: 18.75, long: 98.95,
      zone: "Z", side: "N", row_num: row, position: col,
      planted_date: "2020-01-01", variety: "Monthong", status: "active",
    });
    if (!error) return treeId;
  }
  throw new Error("could not allocate a ZN tree");
}

async function report(treeId: string, worker: string, problem = "thrips"): Promise<string> {
  const at = new Date().toISOString();
  const { data, error } = await admin.rpc("submit_task_log", {
    p: {
      tree_id: treeId, task_def_id: "problem_report_v1", task_type: "problem_report", worker_id: worker,
      submitted_at: at, form_opened_at: at, qr_scanned_at: at, qr_value: `QR_${treeId}_v1`,
      validation_status: "passed", validation_flags: [],
      form_data: { problem_type: problem, location: ["leaf"], severity: "2", photo_spot: "https://x/a.jpg" },
    },
  });
  if (error || data?.error) throw new Error(error?.message ?? data.error);
  return (data as { case_id: string }).case_id;
}

test("a supervisor sees only their zones — lists, dashboard note and direct links", async ({ page }) => {
  const w = await workerId("worker1");
  const mine = await freshTree();
  const other = await freshTreeZN();
  await report(mine, w);
  const otherCase = await report(other, w);

  await loginAs(page, "manager");
  await expect(page.getByTestId("scope-note")).toContainText("ZL");

  await go(page, "/problems");
  await expect(page.getByTestId("problem-row").filter({ hasText: mine })).toBeVisible();
  await expect(page.getByTestId("problem-row").filter({ hasText: other })).toHaveCount(0);

  // Ids from another zone answer "not found" — the list filter can't be skipped by URL.
  expect((await page.request.get(`/api/manager/problems/${otherCase}`)).status()).toBe(404);
  expect((await page.request.get(`/api/manager/trees/${other}`)).status()).toBe(404);
  expect((await page.request.get(`/api/manager/trees/${mine}`)).status()).toBe(200);
  const trees = await (await page.request.get("/api/manager/trees")).json() as { trees: { tree_id: string }[] };
  expect(trees.trees.some((t) => t.tree_id === other)).toBe(false);
  expect(trees.trees.some((t) => t.tree_id === mine)).toBe(true);
});

test("a supervisor assigns only their own team", async ({ page }) => {
  const mine = await freshTree();
  const caseId = await report(mine, await workerId("worker1"));
  const teamMate = await createE2EWorker();           // on the dummy supervisor's team
  const outsider = await createE2EWorker();
  await admin.from("workers").update({ supervisor_id: null }).eq("worker_id", outsider.id);

  await loginAs(page, "manager");
  await go(page, `/problems/${caseId}`);
  const picker = page.getByTestId("case-assignee");
  await expect(picker.locator(`option[value="${teamMate.id}"]`)).toHaveCount(1);
  await expect(picker.locator(`option[value="${outsider.id}"]`)).toHaveCount(0);

  const res = await page.request.put(`/api/manager/problems/${caseId}/assignee`, { data: { workerId: outsider.id } });
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toBe("not_your_team");
  expect((await page.request.put(`/api/manager/problems/${caseId}/assignee`, { data: { workerId: teamMate.id } })).status()).toBe(200);

  // The Workers page lists the team only.
  await go(page, "/workers");
  const table = page.getByRole("table");
  await expect(table.getByText(`E2E ${teamMate.username}`)).toBeVisible();
  await expect(table.getByText(`E2E ${outsider.username}`)).toHaveCount(0);
  expect((await page.request.get(`/api/manager/workers/${outsider.id}`)).status()).toBe(404);
});

test("a supervisor can't open the Staff page", async ({ page }) => {
  await loginAs(page, "manager");
  await go(page, "/managers");
  await expect(page).toHaveURL(/\/dashboard/);
  expect((await page.request.get("/api/owner/managers")).status()).toBe(403);
});

test("an admin sees the whole farm and adds a supervisor with zones, but can't edit admins", async ({ page }) => {
  const other = await freshTreeZN();
  await report(other, await workerId("worker1"));

  await loginAs(page, "admin");
  await expect(page.getByTestId("scope-note")).toHaveCount(0);
  await go(page, "/problems");
  await expect(page.getByTestId("problem-row").filter({ hasText: other })).toBeVisible();

  // Staff page: the admin's own row has no edit controls; supervisors' rows do.
  await go(page, "/managers");
  const adminRow = page.getByTestId("manager-row").filter({ hasText: "admin@farm.local" });
  await expect(adminRow).toBeVisible();
  await expect(adminRow.getByTestId("staff-edit")).toHaveCount(0);
  const supRow = page.getByTestId("manager-row").filter({ hasText: /(?<![a-z_])manager@farm\.local/ });
  await expect(supRow.getByTestId("staff-zones")).toContainText("ZL");
  await expect(supRow.getByTestId("staff-edit")).toBeVisible();

  // Add a supervisor for ZN (no role choice for an admin: supervisors only).
  const username = `e2e_s${Date.now()}`;
  await go(page, "/managers/new");
  await expect(page.locator("#mgr-role")).toHaveCount(0);
  await page.locator("#mgr-name").fill(`E2E ${username}`);
  await page.locator("#mgr-username").fill(username);
  await page.locator("#mgr-password").fill("e2e-pass-123");
  await page.getByTestId("zone-check-ZN").check();
  await page.getByRole("button", { name: th("createAccountButton") }).click();
  await expect(page.getByText(th("accountCreatedTitle"))).toBeVisible();
  await expect.poll(async () => {
    const { data } = await admin.from("users").select("role, zone_sides").eq("display_name", `E2E ${username}`).maybeSingle();
    return data ? `${data.role}:${(data.zone_sides ?? []).join(",")}` : null;
  }).toBe("manager:ZN");

  // An admin can't promote anyone to admin (owners only).
  const { data: sup } = await admin.from("users").select("id").eq("display_name", `E2E ${username}`).single();
  expect((await page.request.patch(`/api/owner/managers/${sup!.id}`, { data: { role: "admin" } })).status()).toBe(403);
  expect((await page.request.patch(`/api/owner/managers/${sup!.id}`, { data: { zoneSides: ["ZN", "ZR"] } })).status()).toBe(200);
});
