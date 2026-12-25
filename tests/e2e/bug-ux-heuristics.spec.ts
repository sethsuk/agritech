import { test, expect } from "@playwright/test";
import { dict } from "@/lib/i18n/dictionary";
import { field, fillQuickTask, freshTree, loginAs, openTask, QUICK_TASK, submitTask, th } from "./helpers";

/**
 * Phase 3 usability fixes (Nielsen heuristics), on a phone. The task-form tests sign in as a
 * supervisor — these forms are theirs since 042; a worker's only forms are problem ones.
 */
test.describe("field form usability", () => {
  let treeId: string;
  test.beforeAll(async () => { treeId = await freshTree(); });
  test.beforeEach(async ({ page }) => { await loginAs(page, "manager"); });

  test("entries survive leaving the form and are restored, with a way to start over", async ({ page }) => {
    await openTask(page, treeId, "fertilizer_application_v1");
    const npk = field(page, "ชนิดปุ๋ย").getByRole("radio", { name: /16-16-16/ });
    await npk.click();
    await expect(npk).toHaveAttribute("aria-checked", "true");

    await page.goto(`/tree/${treeId}`); // e.g. an accidental Back / app switch
    await openTask(page, treeId, "fertilizer_application_v1");
    await expect(page.getByText(th("draftRestored"))).toBeVisible();
    await expect(field(page, "ชนิดปุ๋ย").getByRole("radio", { name: /16-16-16/ })).toHaveAttribute("aria-checked", "true");

    await page.getByRole("button", { name: th("discardDraft") }).click();
    await expect(field(page, "ชนิดปุ๋ย").getByRole("radio", { name: /16-16-16/ })).toHaveAttribute("aria-checked", "false");
  });

  test("a restored draft keeps its form token (no duplicate on resubmit)", async ({ page }) => {
    const first = page.waitForResponse((r) => r.url().endsWith("/api/start-log"));
    await openTask(page, treeId, QUICK_TASK);
    const { logToken } = await (await first).json() as { logToken: string };
    await fillQuickTask(page);

    // Reload (e.g. the phone killed the tab): the draft comes back and its token is renewed.
    const renewed = page.waitForRequest((r) => r.url().endsWith("/api/start-log"));
    await page.reload();
    expect((await renewed).postDataJSON().previousToken).toBe(logToken);
    await expect(page.getByText(th("draftRestored"))).toBeVisible();
    await page.getByRole("button", { name: th("discardDraft") }).click();
  });

  test("after saving, the next step — scanning the next tree — is one tap", async ({ page }) => {
    await openTask(page, treeId, QUICK_TASK);
    await fillQuickTask(page);
    await submitTask(page);
    await expect(page.getByText(th("savedBannerTitle"))).toBeVisible();
    await page.getByRole("button", { name: th("scanNextTree") }).click();
    await expect(page).toHaveURL(/\/scan/);
  });

  test("Back on a filled form offers to save it (farm report), and saving leads to the next tree", async ({ page }) => {
    await openTask(page, treeId, QUICK_TASK);
    await fillQuickTask(page);
    await page.getByRole("button", { name: th("back") }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: th("exitFormDiscard") })).toBeVisible();
    await dialog.getByRole("button", { name: th("exitFormSave") }).click();
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    await page.getByRole("button", { name: th("scanNextTree") }).click();
    await expect(page).toHaveURL(/\/scan/);
  });

  test("a home-screen shortcut opens the home page, not the login page (manifest start_url)", async ({ page, request }) => {
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const res = await request.get(href!); // loads without a session, too
    expect(res.ok()).toBe(true);
    expect((await res.json()).start_url).toBe("/");
  });

  test("a submitted form isn't reopened by Back", async ({ page }) => {
    await openTask(page, treeId, QUICK_TASK);
    await fillQuickTask(page);
    await submitTask(page);
    await expect(page).toHaveURL(new RegExp(`/tree/${treeId}\\?saved=1$`));
    await page.goBack();
    await expect(page).not.toHaveURL(/\/task\//);
  });

  test("pinch-zoom is allowed (no maximum-scale / user-scalable=no)", async ({ page }) => {
    await page.goto("/scan");
    const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewport).not.toMatch(/maximum-scale|user-scalable=no/);
    expect(viewport).toContain("viewport-fit=cover");
  });
});

/** A worker's home is the scanner (042). */
test.describe("worker usability", () => {
  test.beforeEach(async ({ page }) => { await loginAs(page, "worker1"); });

  test("opening the login page while signed in offers one tap to continue", async ({ page }) => {
    await page.goto("/login");
    const banner = page.getByTestId("already-signed-in");
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: th("continueAsSignedIn") }).click();
    await expect(page).toHaveURL(/\/scan$/);
  });

  test("unknown pages show a translated not-found screen with a way home", async ({ page }) => {
    await page.goto("/this-page-does-not-exist");
    await expect(page.getByRole("heading", { name: th("notFoundTitle") })).toBeVisible();
    await page.getByRole("link", { name: th("goHome") }).click();
    await expect(page).toHaveURL(/\/scan/);
  });
});

// Long Burmese labels: in the bottom menu the two lines overlapped and sat off-centre; in the top bar
// they made every supervisor page wider than a 360 px phone.
for (const role of ["manager", "owner"] as const) { // the owner has a sixth tab (Staff)
  test(`the top and bottom bars fit a small phone in every language (${role}, T-112)`, async ({ page }) => {
    await loginAs(page, role);
    for (const lang of ["th", "my", "en"] as const) {
      await page.evaluate((l) => localStorage.setItem("app_lang", l), lang);
      await page.goto("/alerts");
      const nav = page.getByTestId("bottom-nav");
      await expect(nav).toContainText(dict.navBloom[lang]);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [360, 375]) {
        await page.setViewportSize({ width, height: 812 });
        const tabs = await nav.getByRole("link").evaluateAll((links) => links.map((a) => {
          const label = a.lastElementChild!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const [text, tab] = [range.getBoundingClientRect(), a.getBoundingClientRect()];
          const problems = [
            text.left < tab.left - 0.5 || text.right > tab.right + 0.5 ? "wider than its tab" : "",
            Math.abs(text.left + text.right - tab.left - tab.right) > 3 ? "off-centre" : "",
            text.height > 20 && text.height > label.getBoundingClientRect().height + 1 ? "lines overlap" : "",
          ].filter(Boolean);
          return { label: a.textContent, problems };
        }));
        expect(tabs.length).toBe(role === "owner" ? 6 : 5);
        expect(tabs.filter((t) => t.problems.length), `${lang} at ${width}px`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${lang} page at ${width}px`).toBeLessThanOrEqual(width);
        // The page leaves 5rem at the bottom for this bar.
        expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(80);
      }
    }
  });
}
