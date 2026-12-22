// Bildschirmfotos mit Beispieldaten, zur Sichtprüfung der Oberfläche.
// Aufruf: node scripts/shots.mjs <Zielordner> [Schriftgröße] [Breite] [Höhe]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';

const [, , out = 'shots', font = '17', width = '393', height = '852'] = process.argv;
mkdirSync(out, { recursive: true });
const H = 3_600_000;
const day = 24 * H;
const now = Date.parse('2026-12-22T10:42:00Z');
const profileId = 'default';
const entries = [];
const days = [];
const rec = (date, o) => days.push({ id: `${profileId}|${date}`, profileId, date, kind: null, weather: 'none', weatherMin: 0, note: '', tags: [], history: [], updatedAt: 1, ...o });
const sites = ['Kirchturm St. Anna', 'Hauptstraße 5, Köln', 'Halle Müller'];
for (let t = Date.parse('2026-10-01T00:00:00Z'), i = 0; t < Date.parse('2026-12-22T00:00:00Z'); t += day, i++) {
  const date = new Date(t).toISOString().slice(0, 10);
  const wd = new Date(t).getUTCDay();
  if (wd === 0 || (wd === 6 && i % 3)) continue;
  if (['2026-12-08', '2026-12-09'].includes(date)) { rec(date, { kind: 'krank' }); continue; }
  if (date === '2026-12-14') { rec(date, { kind: 'schlechtwetter' }); continue; }
  if (date === '2026-12-16') continue;
  const off = date < '2026-10-25' ? 2 : 1;
  const start = t + (7 - off) * H;
  const short = date === '2026-12-17';
  entries.push({ id: `e${i}`, profileId, date, start, end: start + (short ? 5 : 8 + (i % 4) * 0.25) * H, breaks: [], pauseMin: short ? 0 : 30, location: sites[i % 3], createdAt: 1, updatedAt: 1 });
  if (short) rec(date, { weather: 'rest' });
  if (date === '2026-12-18') rec(date, { note: 'Gaube eingedeckt', tags: ['Regie'], history: [{ at: now - day, field: 'Ende', old: '15:00', new: '15:30' }] });
}
for (const d of ['23', '24', '28', '29', '30', '31']) rec(`2026-12-${d}`, { kind: 'urlaub' });
rec('2026-12-25', { kind: 'feiertag' });
const week = [450, 450, 450, 450, 450, 0, 0];
const backup = JSON.stringify({
  app: 'DTime', format: 1, exportedAt: new Date(now - day).toISOString(),
  data: {
    meta: { id: 'meta', personName: 'Max Müßiggang', activeProfileId: profileId, currentLocation: 'Halle Müller', firstUse: now - 80 * day, lastBackupAt: null, backupSnoozedUntil: 0, installHintSeen: true },
    running: { id: 'current', profileId, start: Date.parse('2026-12-22T06:02:00Z'), breaks: [], stoppedAt: null, location: 'Halle Müller', edits: [] },
    profiles: [{ id: profileId, name: 'Hauptjob', defaultPauseMin: 30, vacationDays: 30, startBalanceMin: 240, createdAt: Date.parse('2026-10-01T06:00:00Z'), updatedAt: 1 }],
    schedules: [{ id: 's', profileId, validFrom: '1970-01-01', summer: week, winter: week, summerWeeks: { from: 17, to: 48 }, winterWeeks: { from: 49, to: 16 }, updatedAt: 1 }],
    entries, days, adjustments: [{ id: 'a', profileId, date: '2026-12-01', type: 'ausbezahlt', minutes: 600, note: 'Novemberlohn', updatedAt: 1 }],
    places: sites.map((name, i) => ({ id: `p${i}`, name, lastUsed: i })),
  },
});

const server = await serve();
const browser = await chromium.launch({ channel: process.env.DTIME_CHANNEL ?? 'msedge' });
const page = await browser.newPage({ viewport: { width: +width, height: +height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', serviceWorkers: 'block', reducedMotion: 'reduce' });
page.setDefaultTimeout(6000);
await page.clock.install({ time: now });
await page.goto(server.url);
await page.evaluate((f) => (document.documentElement.style.fontSize = `${f}px`), font);
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const nav = (name) => page.getByRole('navigation').getByRole('button', { name }).click();
const settle = () => page.waitForTimeout(150);

await shot('01-leer');
await nav('Einstellungen');
await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
await page.locator('.segmented').getByRole('button', { name: 'Ersetzen' }).click();
await shot('02-wiederherstellen');
await page.locator('.sheet-foot').getByRole('button', { name: 'Ersetzen' }).click();
await page.locator('dialog').waitFor({ state: 'detached' });
await page.clock.fastForward(4000);
await shot('03-einstellungen');
await btn(/^Wöchentliche Sollstunden/).click();
await settle();
await shot('04-sollstunden');
await btn('Schließen').click();
await nav('Zeiterfassung');
await settle();
await shot('05-laeuft');
await btn(/^Abwesenheit/).click();
await shot('06-abwesenheit');
await btn('Urlaub').click();
await btn('Mehrere Tage').click();
await shot('07-urlaub');
await btn('Schließen').click();
await nav('Kalender');
await settle();
await shot('08-kalender');
await page.locator('[data-date="2026-12-18"]').click();
await settle();
await shot('09-tag');
await page.locator('.sheet-body').evaluate((e) => (e.scrollTop = e.scrollHeight));
await shot('10-tag-unten');
await btn('Schließen').click();
await nav('Übersicht');
await settle();
await shot('11-uebersicht');
await page.locator('main').evaluate((e) => (e.scrollTop = e.scrollHeight));
await shot('12-uebersicht-unten');
await nav('Nachweis');
await page.locator('main').evaluate((e) => (e.scrollTop = 620));
await shot('13-nachweis');
await nav('Zeiterfassung');
await btn('Stopp').click();
await page.getByRole('heading', { name: /Gestoppt/ }).waitFor();
await settle();
await shot('14-stopp');
for (const mode of ['Monat', 'Jahr']) {
  if (mode === 'Monat') {
    await btn('Speichern').click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    await nav('Nachweis');
  } else await btn('Jahr').click();
  await btn('PDF').click();
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), btn('Herunterladen').click()]);
  await d.saveAs(`${out}/${mode}.pdf`);
}
await browser.close();
await server.stop();
