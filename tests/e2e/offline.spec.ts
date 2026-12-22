import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, webkit, type BrowserContext, type Page } from '@playwright/test';
import { serve } from '../../scripts/serve.mjs';
import { button } from './helpers';

/** Eigener Server je Test. „Offline“ heißt hier: Netz getrennt UND Server abgeschaltet. */
const launch = (name: string, dir: string): Promise<BrowserContext> =>
  (name === 'webkit' ? webkit : chromium).launchPersistentContext(dir, {
    viewport: { width: 393, height: 852 },
    locale: 'de-DE',
    serviceWorkers: 'allow',
    ...(name === 'chromium' && process.env.DTIME_CHANNEL ? { channel: process.env.DTIME_CHANNEL } : {}),
  });

/** Wartet, bis alle Dateien offline liegen und der Service Worker die Seite steuert */
async function installed(page: Page): Promise<boolean> {
  if (!(await page.evaluate(() => 'serviceWorker' in navigator))) return false;
  const state = () =>
    page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return navigator.serviceWorker.controller ? 'bereit' : `installing=${r?.installing?.state} waiting=${r?.waiting?.state} active=${r?.active?.state}`;
    });
  await expect.poll(state, { timeout: 10_000 }).toBe('bereit');
  return true;
}

test('Offline: neu öffnen, Start, Pause, Neustart des Browsers, Stopp, speichern, PDF', async ({ browserName }) => {
  const dir = mkdtempSync(join(tmpdir(), 'dtime-'));
  const server = await serve();
  let ctx = await launch(browserName, dir);
  let page = await ctx.newPage();
  await page.goto(server.url);
  const supported = await installed(page);
  test.skip(!supported, 'Dieser Testbrowser unterstützt keine Service Worker');
  await button(page, 'Verstanden').click();
  await expect(page.locator('dialog')).toHaveCount(0); // schließt erst, wenn gespeichert ist
  await server.stop();
  await ctx.setOffline(true);

  await page.reload();
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await button(page, 'Pause').click();
  await button(page, 'Fortsetzen').click();
  await expect(button(page, 'Pause')).toBeVisible();

  // Handy aus und wieder an: kompletter Neustart ohne Netz
  await ctx.close();
  ctx = await launch(browserName, dir);
  await ctx.setOffline(true);
  page = await ctx.newPage();
  await page.goto(server.url);
  await expect(button(page, 'Stopp')).toBeVisible();
  await button(page, 'Stopp').click();
  await expect(page.getByRole('heading', { name: /Gestoppt um/ })).toBeVisible();
  await page.reload();
  await button(page, 'Speichern').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(button(page, 'Start')).toBeVisible();

  await page.getByRole('navigation').getByRole('button', { name: 'Nachweis' }).click();
  await button(page, 'PDF').click();
  await expect(page.getByText('PDF ist fertig')).toBeVisible();
  await ctx.close();
});

test('Update wird angezeigt, erst auf Tipp geladen und behält Daten', async ({ browserName }) => {
  let next = false;
  const server = await serve(0, '/dtime/', (name, body) =>
    !next ? body : name === 'sw.js' ? Buffer.from(String(body).replace(/const VERSION = '/, "const VERSION = 'neu-")) : name === 'index.html' ? Buffer.from(String(body).replace('<title>DTime', '<title>DTime neu')) : body,
  );
  const ctx = await launch(browserName, mkdtempSync(join(tmpdir(), 'dtime-')));
  const page = await ctx.newPage();
  await page.goto(server.url);
  test.skip(!(await installed(page)), 'Dieser Testbrowser unterstützt keine Service Worker');
  await button(page, 'Verstanden').click();
  await expect(page.locator('dialog')).toHaveCount(0); // schließt erst, wenn gespeichert ist
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await expect(page.getByText('Neue Version verfügbar')).toHaveCount(0);

  next = true;
  await button(page, /^Arbeitsort/).click();
  await page.getByLabel('Neuer Ort').fill('Halle');
  await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    await r!.update();
    while (!r!.waiting) await new Promise((x) => setTimeout(x, 50));
  });
  // Während der Eingabe bleibt alles stehen
  await expect(page.getByText('Neue Version verfügbar')).toHaveCount(0);
  await expect(page.getByLabel('Neuer Ort')).toHaveValue('Halle');
  await button(page, 'Übernehmen').click();
  await expect(page.getByText('Neue Version verfügbar')).toBeVisible();
  await expect(page).toHaveTitle('DTime');
  await Promise.all([page.waitForEvent('load'), button(page, 'Aktualisieren').click()]);
  await expect(page).toHaveTitle('DTime neu');
  await expect(button(page, 'Stopp')).toBeVisible();
  await expect(page.getByText('Halle')).toBeVisible();
  await expect(page.getByText('Neue Version verfügbar')).toHaveCount(0);
  await ctx.close();
  await server.stop();
});

test('Manifest, Icon und Pfade stimmen im Unterordner', async ({ page, request, baseURL }) => {
  await page.goto('./');
  const href = async (sel: string) => page.locator(sel).evaluate((e: HTMLLinkElement) => e.href);
  const m = await (await request.get(await href('link[rel=manifest]'))).json();
  expect(m).toMatchObject({ name: 'DTime', display: 'standalone', start_url: './', scope: './' });
  for (const i of m.icons) expect((await request.get(new URL(i.src, baseURL).href)).status()).toBe(200);
  const icon = await (await request.get(await href('link[rel=apple-touch-icon]'))).body();
  expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([180, 180]);
});
