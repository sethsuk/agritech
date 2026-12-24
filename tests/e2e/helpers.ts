import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { resolve } from "path";
import ws from "ws";
import { dict, type DictKey } from "../../lib/i18n/dictionary";
import { fmt } from "../../lib/i18n/labels";
import { toAuthPassword } from "../../lib/auth/pin";

(globalThis as { WebSocket?: unknown }).WebSocket ??= ws;
config({ path: resolve(process.cwd(), process.env.ENV_FILE ?? ".env.local"), quiet: true });

// Real UI login per test, rather than a shared storageState file: Supabase rotates
// refresh tokens on use, so one browser context's session refresh silently invalidates
// a storageState file still sitting on disk for every other context that loads it
// afterward. Logging in fresh avoids that class of cross-test flakiness entirely.
export const CREDENTIALS = {
  worker1: { username: "worker1", password: "1111", path: /\/scan/ },
  worker2: { username: "worker2", password: "2222", path: /\/scan/ },
  // A supervisor (role `manager`) of zones AL/AN/AR + the e2e zone ZL/ZR; e2e workers are on
  // their team (createE2EWorker). scripts/seed-users.ts sets both up.
  manager: { username: "manager@farm.local", password: "manager1234", path: /\/dashboard/ },
  admin: { username: "admin@farm.local", password: "admin1234", path: /\/dashboard/ },
  owner: { username: "owner@farm.local", password: "owner1234", path: /\/dashboard/ },
} as const;

/** UI text in Thai (the default language) straight from the dictionary, so copy edits don't break tests. */
export function th(key: DictKey, vars?: Record<string, string | number>): string {
  return fmt(dict[key].th, vars);
}

/**
 * Pin the UI to Thai (the default) before signing in. Without this, signing in switches
 * the UI to the language the worker's manager set (Burmese for the seeded workers) —
 * correct behaviour, but it would break the Thai text lookups in tests. Recorded as a
 * pick made on the login screen (lang_picked), which the sign-in honours.
 */
export async function pinThai(page: Page) {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem("app_lang")) localStorage.setItem("app_lang", "th");
      if (!localStorage.getItem("app_user")) sessionStorage.setItem("lang_picked", "th");
    } catch {}
  });
}

export async function loginWith(page: Page, username: string, password: string, opts: { keepLang?: boolean } = {}) {
  if (!opts.keepLang) await pinThai(page);
  await page.goto("/login");
  await page.getByLabel(th("usernameOrEmailLabel")).fill(username);
  await page.getByLabel(th("passwordLabel")).fill(password);
  await page.getByRole("button", { name: th("loginButton") }).click();
}

export async function loginAs(page: Page, role: keyof typeof CREDENTIALS) {
  const { username, password, path } = CREDENTIALS[role];
  await loginWith(page, username, password);
  // Landing after sign-in takes about a second: a wrong landing page should fail in 15 s with
  // a clear message, not sit until the 90 s test timeout (a whole run once crawled that way).
  await page.waitForURL(path, { timeout: 15_000 });
}

/** Service-role client for arranging and asserting test data directly. */
export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

/**
 * A brand-new tree in the e2e-only zone "Z" (ZL<row>-<col>), so each test starts from
 * a clean tree with no sets/logs. global-teardown deletes every Z tree and its data.
 */
export async function freshTree(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = 1 + Math.floor(Math.random() * 99);
    const col = 1 + Math.floor(Math.random() * 99);
    const treeId = `ZL${row}-${col}`;
    const { error } = await admin.from("trees").insert({
      tree_id: treeId, qr_code: `QR_${treeId}_v1`, lat: 18.75, long: 98.95,
      zone: "Z", side: "L", row_num: row, position: col,
      planted_date: "2020-01-01", variety: "Monthong", status: "active",
    });
    if (!error) return treeId;
  }
  throw new Error("could not allocate a fresh e2e tree");
}

export async function workerId(username: string): Promise<string> {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  const u = data.users.find((x) => x.email === `${username}@farm.local`);
  if (!u) throw new Error(`no user ${username}`);
  return u.id;
}

/**
 * page.goto that survives the app's own client-side navigation landing at the same moment
 * (WebKit reports "interrupted by another navigation" after a login redirect or a form's
 * router.replace) — retry until our navigation wins. Use it instead of page.goto in specs.
 */
export async function go(page: Page, url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url);
      return;
    } catch (err) {
      if (attempt >= 3 || !String(err).includes("interrupted by another navigation")) throw err;
      await page.waitForLoadState("load");
    }
  }
}

/** Open a task form for a tree as if its QR had just been scanned. */
export async function openTask(page: Page, treeId: string, taskDefId: string) {
  await go(page, `/tree/${treeId}`);
  await page.evaluate(([id]) => {
    sessionStorage.setItem("scan", JSON.stringify({
      treeId: id, qrValue: `QR_${id}_v1`, scannedAt: new Date(Date.now() - 60_000).toISOString(),
    }));
  }, [treeId]);
  await go(page, `/tree/${treeId}/task/${taskDefId}`);
  await page.getByRole("button", { name: th("submitButton") }).waitFor();
}

/** Submit the open task form and wait for the result toast. */
export async function submitTask(page: Page) {
  await page.getByRole("button", { name: th("submitButton") }).click();
}

/** A task-form field card, found by its (Thai) label. */
export function field(page: Page, label: string) {
  return page.getByRole("group", { name: label });
}

/** Type a number into a NumericCounter inside a field card. */
export async function setNumber(page: Page, label: string, n: number) {
  const card = field(page, label);
  const tap = card.getByRole("button", { name: th("numericTapToSet") });
  const input = card.getByRole("spinbutton");
  await tap.or(input).first().waitFor(); // the form may still be loading
  if (await tap.isVisible()) await tap.click();
  await input.fill(String(n));
  await input.blur();
}

/**
 * The quickest task to fill in: the soil check (pH + moisture). Values inside the warn
 * ranges, so the log isn't flagged. (Watering used to play this role — it's now a zone
 * routine on /today, not a per-tree task.)
 */
export const QUICK_TASK = "soil_acidity_check_v1";
export const QUICK_TASK_NAME = { th: "ตรวจค่ากรดดิน", en: "Soil acidity check" };
export const QUICK_FORM = { ph: 6, moisture_pct: 40 };
export async function fillQuickTask(page: Page, moisture = 40) {
  await setNumber(page, "ค่า pH", 6);
  await setNumber(page, "ความชื้น (%)", moisture);
}

/** The dummy supervisor's user id (manager@farm.local) — e2e workers join their team. */
let supervisorIdCache: string | null = null;
async function dummySupervisorId(): Promise<string | null> {
  if (supervisorIdCache) return supervisorIdCache;
  for (let page = 1; page <= 10; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const u = data?.users.find((x) => x.email === "manager@farm.local");
    if (u) return (supervisorIdCache = u.id);
    if (!data || data.users.length < 200) break;
  }
  return null;
}

/** A throwaway worker account (e2e_ prefix → deleted by global-teardown), on the dummy supervisor's team. */
export async function createE2EWorker(pin = "4321"): Promise<{ username: string; id: string; pin: string }> {
  const username = `e2e_w${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const { data, error } = await admin.auth.admin.createUser({
    email: `${username}@farm.local`, password: toAuthPassword(pin), email_confirm: true,
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  await admin.from("users").insert({ id: data.user.id, role: "worker", display_name: `E2E ${username}` });
  await admin.from("workers").insert({
    worker_id: data.user.id, language: "th", assigned_zones: ["A", "Z"], trust_tier: "audit",
    supervisor_id: await dummySupervisorId(),
  });
  return { username, id: data.user.id, pin };
}

/** Submit a log through the service-role RPC (arrange state without driving the UI). */
export async function rpcSubmit(treeId: string, workerId: string, taskType: string, taskDefId: string, form: object, secs = 0) {
  const at = new Date(Date.now() + secs * 1000).toISOString();
  const { data, error } = await admin.rpc("submit_task_log", {
    p: {
      tree_id: treeId, task_def_id: taskDefId, task_type: taskType, worker_id: workerId,
      submitted_at: at, form_opened_at: at, qr_scanned_at: at, qr_value: `QR_${treeId}_v1`,
      validation_status: "passed", validation_flags: [], form_data: form,
    },
  });
  if (error) throw new Error(error.message);
  return data as { log_id: string; set_id: string };
}

/**
 * A ribbon group on a tree (041), arranged through the RPCs: the season's first bloom (if
 * the tree has none open), then one ribbon colour with `n` fruit. Returns the ribbon log's
 * result — `set_id` is the new group.
 */
export async function rpcGroup(treeId: string, workerId: string, color: string, n: number) {
  const { data: season } = await admin.from("open_seasons").select("tree_id").eq("tree_id", treeId).maybeSingle();
  if (!season) await rpcSubmit(treeId, workerId, "bloom_log", "bloom_log_v1", {}, -1);
  return rpcSubmit(treeId, workerId, "ribbon_tag", "ribbon_tag_v1", { ribbon_counts: { [color]: n } });
}

/**
 * A problem case arranged the 042 way: a worker's report (photos + how bad, no diagnosis),
 * then a supervisor sorts it into `problems` (manager account as the actor). Returns the
 * report's log id and the cases, in the order given.
 */
export async function rpcReportCase(treeId: string, worker: string, problems: string | string[], severity = 2) {
  const report = await rpcSubmit(treeId, worker, "problem_report", "problem_report_v1",
    { severity: String(severity), photo_spot: ["https://x/report.jpg"] });
  const list = Array.isArray(problems) ? problems : [problems];
  const { data, error } = await admin.rpc("sort_problem_report", {
    p_report: report.log_id, p_actor: await workerId("manager"),
    p_problems: list.map((p) => ({ problem_type: p, severity })), p_note: null,
    // Open the cases on this machine's clock, like the logs specs submit next: left to the
    // DB's clock, a laptop running a few ms behind put a follow-up check "before" its case
    // opened, so the case ignored it (flaky ready-to-close test, Dec 2026).
    p_at: new Date().toISOString(),
  });
  if (error || data?.error) throw new Error(error?.message ?? data.error);
  const caseIds = (data as { case_ids: string[] }).case_ids;
  return { log_id: report.log_id, case_id: caseIds[0], case_ids: caseIds };
}
