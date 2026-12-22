// Prüft wiederholt, ob die Offline-Einrichtung beim ersten Besuch zuverlässig fertig wird.
// Aufruf: node scripts/sw-check.mjs [Anzahl]
import { chromium } from '@playwright/test';
import { serve } from './serve.mjs';

const runs = Number(process.argv[2] ?? 12);
const server = await serve();
const browser = await chromium.launch({ channel: process.env.DTIME_CHANNEL ?? 'msedge' });
const one = async (i) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const log = [];
  page.on('console', (m) => log.push(m.text()));
  page.on('requestfailed', (r) => log.push(`${r.url()} ${r.failure()?.errorText}`));
  ctx.on('serviceworker', (w) => w.on('console', (m) => log.push(`sw: ${m.text()}`)));
  await page.goto(server.url);
  const r = await page.evaluate(async () => {
    const t = Date.now();
    const state = async () => {
      const g = await navigator.serviceWorker.getRegistration();
      return { controller: !!navigator.serviceWorker.controller, installing: g?.installing?.state, waiting: g?.waiting?.state, active: g?.active?.state, reg: !!g };
    };
    while (Date.now() - t < 6000 && !navigator.serviceWorker.controller) await new Promise((x) => setTimeout(x, 50));
    const names = await caches.keys();
    const files = names.length ? (await (await caches.open(names[0])).keys()).length : 0;
    return { ms: Date.now() - t, ...(await state()), files };
  });
  console.log(i, JSON.stringify(r), log.join(' | '));
  await ctx.close();
  return r.controller;
};
let ok = 0;
for (let i = 0; i < runs; i += 3) ok += (await Promise.all([0, 1, 2].map((k) => one(i + k)))).filter(Boolean).length;
console.log(`${ok} von ${Math.ceil(runs / 3) * 3} in Ordnung`);
await browser.close();
await server.stop();
