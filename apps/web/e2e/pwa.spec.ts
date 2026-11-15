import { expect, test } from "@playwright/test";

/**
 * Installable PWA checks (spec §13 Phase 7). Lighthouse 12+ dropped its PWA category, so
 * this asks Chrome directly (the same installability check the install prompt uses) and
 * checks the service worker and offline shell. Needs a production build, because the
 * service worker is off in dev:
 *   pnpm build && pnpm exec next start --port 3005
 *   PWA_BASE_URL=http://localhost:3005 pnpm e2e pwa
 */
const BASE = process.env.PWA_BASE_URL;

test("installable, service worker active, shell works offline", async ({ page, context }) => {
  test.skip(!BASE, "set PWA_BASE_URL to a production build");
  const base = BASE!.replace(/\/$/, "");

  const manifest = await (await page.request.get(`${base}/manifest.json`)).json();
  expect(manifest).toMatchObject({ name: expect.any(String), short_name: expect.any(String), start_url: "/", display: "standalone" });
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);

  await page.goto(`${base}/`);
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated");
  await page.reload();
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Playwright contexts are incognito-like, where Chrome never offers install; that one
  // says nothing about the app. Anything else (manifest, icons, start_url...) fails.
  expect(installabilityErrors.filter((e) => e.errorId !== "in-incognito")).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("tutor");
  await context.setOffline(false);
});
