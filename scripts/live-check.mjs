// Prüft die veröffentlichte Seite: Dateien, fremde Server, Offline-Start, Erfassung, PDF.
// Aufruf: node scripts/live-check.mjs https://<name>.github.io/<repo>/ [Bildschirmfoto.png]
import { chromium, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, shot] = process.argv.slice(2);
const { defaultBrowserType: _, ...iphone } = devices['iPhone 15'];
const dir = mkdtempSync(join(tmpdir(), 'dtime-live-'));
const launch = () => chromium.launchPersistentContext(dir, { ...iphone, locale: 'de-DE', channel: process.env.DTIME_CHANNEL ?? 'msedge' });
const foreign = new Set();
const errors = [];
const watch = (ctx) => {
  ctx.setDefaultTimeout(10_000);
  ctx.on('request', (r) => /^https?:/.test(r.url()) && !r.url().startsWith(url) && foreign.add(r.url()));
  ctx.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  ctx.on('weberror', (e) => errors.push(String(e.error())));
};
const ok = (name, pass, info = '') => {
  console.log(`${pass ? 'ok    ' : 'FEHLER'} ${name} ${info}`);
  if (!pass) process.exitCode = 1;
};
const btn = (page, name) => page.getByRole('button', { name, exact: true });

let ctx = await launch();
try {
  watch(ctx);
  let page = await ctx.newPage();
  const res = await page.goto(url);
  ok('Seite lädt', res.status() === 200, await page.title());
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  ok('Offline-Speicher eingerichtet', true);
  ok('kein falscher Update-Hinweis', (await page.getByText('Neue Version verfügbar').count()) === 0);
  const links = await page.evaluate(() => [...document.querySelectorAll('link[href]')].map((l) => l.href));
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  ok('Manifest', manifest.name === 'DTime' && manifest.display === 'standalone', `${manifest.name}, ${manifest.display}`);
  for (const l of [...links, ...manifest.icons.map((i) => new URL(i.src, url).href)]) {
    const r = await ctx.request.get(l);
    if (r.status() !== 200) ok(l, false, String(r.status()));
  }
  ok('Icons und verlinkte Dateien', process.exitCode !== 1);

  await btn(page, 'Verstanden').click();
  await page.waitForFunction(() => !document.querySelector('dialog'));
  await ctx.setOffline(true);
  await page.reload();
  await btn(page, 'Start').click();
  await btn(page, 'Stopp').waitFor();
  ok('ohne Netz geladen und gestartet', true);
  if (shot) await page.screenshot({ path: shot });
  await ctx.close();

  ctx = await launch();
  watch(ctx);
  await ctx.setOffline(true);
  page = await ctx.newPage();
  await page.goto(url);
  await btn(page, 'Stopp').click();
  await btn(page, 'Speichern').click();
  await btn(page, 'Start').waitFor();
  ok('nach Neustart ohne Netz gestoppt und gespeichert', true);
  for (const tab of ['Kalender', 'Übersicht', 'Einstellungen', 'Nachweis']) await page.getByRole('navigation').getByRole('button', { name: tab }).click();
  await btn(page, 'PDF').click();
  await page.getByText('PDF ist fertig').waitFor();
  ok('alle Reiter und PDF ohne Netz', true);
} catch (e) {
  ok('Ablauf', false, e.message);
}
ok('keine fremden Server', foreign.size === 0, [...foreign].join(' '));
ok('keine Fehlermeldungen', errors.length === 0, errors.join(' | '));
await ctx.close();
