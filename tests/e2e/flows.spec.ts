import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { addTimes, button, open, openDay, saveSheet, tab, test, wait } from './helpers';

test.use({ serviceWorkers: 'block' });

const TABS = ['Zeiterfassung', 'Kalender', 'Übersicht', 'Nachweis', 'Einstellungen'];

test('Hinweis zum Home-Bildschirm erscheint nur beim ersten Öffnen', async ({ page }) => {
  await open(page, '2026-06-01', '07:00');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(button(page, 'Start')).toBeVisible();
  await expect(page.getByText('Zuerst zum Home-Bildschirm')).toHaveCount(0);
});

test('Arbeitstag mit Pausentaste, Neuladen und Stopp', async ({ page }) => {
  await open(page, '2026-06-01', '07:00');
  await button(page, /^Arbeitsort/).click();
  await page.getByLabel('Neuer Ort').fill('Kirchturm Süd');
  await button(page, 'Übernehmen').click();
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await expect(page.getByText('15:00')).toBeVisible();
  await wait(page, 5);
  await page.reload();
  await expect(page.locator('.start-time')).toContainText('5:00:0');
  await button(page, 'Pause').click();
  await wait(page, 0, 20);
  await expect(page.getByText('Pause seit 12:00')).toBeVisible();
  await expect(page.locator('.start-time')).toContainText('5:00:0');
  await button(page, 'Fortsetzen').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await wait(page, 2, 40);
  await button(page, 'Stopp').click();
  await expect(page.getByRole('heading', { name: 'Gestoppt um 15:00' })).toBeVisible();
  // erfasste 20 Minuten statt der Standardpause, kein doppelter Abzug
  await expect(page.locator('.tile-pause')).toContainText('20 min');
  await expect(page.locator('.preview')).toContainText('7:40');
  await saveSheet(page);
  await expect(button(page, 'Start')).toBeVisible();
  await tab(page, 'Kalender');
  const row = page.locator('[data-date="2026-06-01"]');
  await expect(row).toContainText('7:40');
  await expect(row).toContainText('Kirchturm Süd');
  await expect(row.locator('.sym-work')).toBeVisible();
});

test('Offenes Stopp-Fenster kommt nach dem Schließen wieder, Endzeit bleibt', async ({ page }) => {
  await open(page, '2026-06-01', '07:00');
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await wait(page, 8);
  await button(page, 'Stopp').click();
  await expect(page.getByRole('heading', { name: 'Gestoppt um 15:00' })).toBeVisible();
  await wait(page, 3);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Gestoppt um 15:00' })).toBeVisible();
  await button(page, 'Weiterarbeiten').click();
  await expect(page.locator('.start-time')).toContainText('11:00:0');
});

test('Pause anpassen und Rest Schlechtwetter', async ({ page }) => {
  await open(page, '2026-06-01', '07:00');
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await wait(page, 5);
  await button(page, 'Stopp').click();
  await expect(page.locator('.tile-pause')).toContainText('30 min');
  await page.locator('.tile-pause').click();
  await button(page, 'Keine').click();
  await page.locator('.tile-switch').click();
  await expect(page.locator('.preview')).toHaveText('Arbeitszeit5:00Pause0:00Schlechtwetter2:30');
  await saveSheet(page);
  await tab(page, 'Kalender');
  const row = page.locator('[data-date="2026-06-01"]');
  await expect(row.locator('.sym-work')).toBeVisible();
  await expect(row.locator('.sym-rain')).toBeVisible();
});

test('Doppeltes Starten in zwei Fenstern wird verhindert', async ({ page, context }) => {
  await open(page, '2026-06-01', '07:00');
  const second = await context.newPage();
  await second.clock.install({ time: new Date('2026-06-01T05:00:00Z') });
  await second.goto('./');
  await expect(button(second, 'Start')).toBeVisible();
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('.tact')!.click());
  await expect(button(page, 'Stopp')).toBeVisible();
  await expect(button(second, 'Stopp')).toBeVisible();
});

test('Vergessener Stopp: Nachfrage, Korrektur, Kennzeichen bearbeitet', async ({ page }) => {
  await open(page, '2026-06-01', '07:00');
  await button(page, 'Start').click();
  await expect(button(page, 'Stopp')).toBeVisible();
  await wait(page, 23);
  await page.reload();
  await expect(page.getByText('Hast du den Stopp vergessen?')).toBeVisible();
  await button(page, 'Ende nachtragen').click();
  await page.getByLabel('Ende', { exact: true }).fill('06:00');
  await expect(page.getByText('Das Ende liegt nicht nach dem Beginn.')).toBeVisible();
  await expect(button(page, 'Zeiten übernehmen')).toBeDisabled();
  await page.getByLabel('Ende', { exact: true }).fill('16:00');
  await button(page, 'Zeiten übernehmen').click();
  await expect(page.getByRole('heading', { name: 'Gestoppt um 16:00' })).toBeVisible();
  await saveSheet(page);
  await tab(page, 'Kalender');
  await openDay(page, '2026-06-01');
  await page.getByText('Bearbeitet, 1 Änderung').click();
  await expect(page.getByText('nicht gestoppt → 16:00')).toBeVisible();
});

test('Kalender: nachtragen, Folgetag, Symbole im Sommer und Winter, löschen', async ({ page }) => {
  await open(page, '2026-04-22', '18:00');
  await tab(page, 'Kalender');
  // Nachtschicht vom 20.04.
  await addTimes(page, '2026-04-20', '22:00', '06:00');
  await expect(page.getByText('Das Ende liegt nicht nach dem Beginn.')).toBeVisible();
  await expect(button(page, 'Speichern')).toBeDisabled();
  await page.getByText('Ende am Folgetag').click();
  await saveSheet(page);
  await expect(page.locator('[data-date="2026-04-20"]')).toContainText('7:30');
  // KW 16 ist Winter, KW 17 ist Sommer
  for (const [date, sym] of [['2026-04-17', '.sym-snow'], ['2026-04-21', '.sym-rain']] as const) {
    await openDay(page, date);
    await button(page, 'Schlechtwetter').click();
    await saveSheet(page);
    await expect(page.locator(`[data-date="${date}"] ${sym}`)).toBeVisible();
  }
  await expect(page.locator('[data-date="2026-04-18"] .sym-free')).toBeVisible();
  await expect(page.locator('[data-date="2026-04-25"] .sym-free')).toHaveCount(0);
  await openDay(page, '2026-04-20');
  await button(page, 'Alle Einträge dieses Tages löschen').click();
  await button(page, 'Löschen').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('[data-date="2026-04-20"]')).toContainText('Eintrag fehlt');
});

test('Kalender lädt beim Scrollen nach, „Heute“ springt zurück', async ({ page }) => {
  await open(page, '2026-06-15', '12:00');
  await tab(page, 'Kalender');
  await expect(page.locator('[data-date="2026-06-15"]')).toBeInViewport();
  await page.locator('.cal-list').evaluate((el) => (el.scrollTop = 0));
  await expect(page.locator('[data-date="2025-06-10"]')).toHaveCount(1);
  await expect(page.locator('[data-date="2025-12-01"]')).toBeInViewport();
  await button(page, 'Heute').click();
  await expect(page.locator('[data-date="2026-06-15"]')).toBeInViewport();
});

test('Mehrtägiger Urlaub über Wochenende und Feiertag, Konflikt mit Rückfrage', async ({ page }) => {
  await open(page, '2026-05-13', '18:00');
  await tab(page, 'Kalender');
  await openDay(page, '2026-05-14');
  await button(page, 'Feiertag').click();
  await saveSheet(page);
  await openDay(page, '2026-05-18');
  await button(page, 'Krankheitstag').click();
  await saveSheet(page);
  await tab(page, 'Zeiterfassung');
  await button(page, /^Abwesenheit/).click();
  await button(page, 'Urlaub').click();
  await button(page, 'Mehrere Tage').click();
  await page.getByLabel('Anzahl Arbeitstage', { exact: true }).fill('4');
  await expect(page.locator('.plan-set')).toHaveText([/Mi 13\.05/, /Fr 15\.05/, /Di 19\.05/]);
  await expect(page.locator('.plan-holiday')).toContainText('14.05.2026');
  await expect(page.locator('.plan-free')).toHaveCount(2);
  await expect(page.locator('.plan-conflict')).toContainText('Krankheitstag, bleibt');
  await page.getByText('Vorhandene Einträge ersetzen').click();
  await button(page, '4 Tage eintragen').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await tab(page, 'Übersicht');
  await expect(page.locator('.stat', { hasText: 'Urlaubstage' })).toContainText('4');
  await expect(page.locator('.stat', { hasText: 'Krankheitstage' })).toContainText('0');
});

test('Übersicht: heutige Zeit, Ende, Zeiträume, Überstundenkonto', async ({ page }) => {
  await open(page, '2026-06-03', '07:00');
  await tab(page, 'Kalender');
  await addTimes(page, '2026-06-02', '07:00', '16:30');
  await saveSheet(page);
  await tab(page, 'Zeiterfassung');
  await button(page, 'Start').click();
  await wait(page, 4);
  await tab(page, 'Übersicht');
  await expect(page.locator('.hero .huge')).toHaveText('4:00');
  await expect(page.locator('.hero')).toContainText('bis 15:00 Uhr (inkl. 30 min Pause)');
  await expect(page.locator('.stat', { hasText: 'Überstunden' })).toContainText('+1:30');
  await page.getByRole('button', { name: /Dienstag, 02\.06\.2026/ }).click();
  await expect(page.locator('.bars-read')).toContainText('9:00 Arbeit');
  await button(page, 'Jahr').click();
  await expect(page.locator('.pager')).toContainText('2026');
  await button(page, 'Woche').click();
  await expect(page.locator('.pager')).toContainText('KW 23');
  await button(page, /^Überstundenstand/).click();
  await button(page, 'Ausbezahlt').click();
  await page.getByLabel('Dauer in Stunden', { exact: true }).fill('0,5');
  await button(page, 'Buchung speichern').click();
  await expect(page.locator('dialog')).toContainText('Heute: +1:00 Std.');
});

test('Einstellungen und Nachweis: Sollstunden ab Datum, PDF, CSV', async ({ page }) => {
  await open(page, '2026-06-15', '18:00');
  await tab(page, 'Kalender');
  await addTimes(page, '2026-06-01', '07:00', '16:00');
  await saveSheet(page);
  await tab(page, 'Einstellungen');
  await page.getByLabel('Name auf dem Stundennachweis').fill('Jörg Müßig');
  await button(page, /^Wöchentliche Sollstunden/).click();
  await expect(page.locator('.sum-line')).toContainText('37:30');
  await page.getByLabel('Montag', { exact: true }).fill('8');
  await expect(page.locator('.sum-line')).toContainText('38:00');
  await page.getByLabel('Bis KW', { exact: true }).fill('47');
  await expect(page.getByText('Lücke: KW 48')).toBeVisible();
  await expect(button(page, 'Speichern')).toBeDisabled();
  await page.getByLabel('Bis KW', { exact: true }).fill('48');
  await page.getByLabel('Gültig ab').fill('2026-06-08');
  await saveSheet(page);

  await tab(page, 'Nachweis');
  await expect(page.locator('.proof', { hasText: '01.06.2026' })).toContainText('7:30');
  await expect(page.locator('.proof', { hasText: '01.06.2026' })).toContainText('+1:00');
  const grab = async (name: string) => {
    await button(page, name).click();
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Herunterladen').click()]);
    return { name: file.suggestedFilename(), data: readFileSync(await file.path()) };
  };
  const pdf = await grab('PDF');
  expect(pdf.name).toBe('DTime_Stundennachweis_2026-06_Joerg-Muessig.pdf');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(pdf.data) }).promise;
  const text = (await (await doc.getPage(1)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join('|');
  for (const t of ['Jörg Müßig', 'Überstunden', '8:30 (8,50)', '+1:00 (1,00)', '01.06.2026', 'KW 23 bis 27']) expect(text).toContain(t);
  const csv = await grab('CSV');
  expect(csv.data.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  expect(csv.data.toString('utf8')).toContain('23;01.06.2026;Mo;07:00;16:00;0:30;8:30;8,50;7:30;7,50;1:00;1,00');
  await button(page, 'Jahr').click();
  const year = await grab('PDF');
  expect((await getDocument({ data: new Uint8Array(year.data) }).promise).numPages).toBe(2);
});

test('Sicherung, doppelt bestätigtes Löschen und Wiederherstellung', async ({ page }) => {
  await open(page, '2026-06-15', '18:00');
  await tab(page, 'Kalender');
  await addTimes(page, '2026-06-12', '07:00', '15:00');
  await saveSheet(page);
  await tab(page, 'Einstellungen');
  await button(page, 'Sicherung erstellen').click();
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Herunterladen').click()]);
  expect(file.suggestedFilename()).toBe('DTime_Sicherung_2026-06-15_18-00.json');
  const json = readFileSync(await file.path());
  await expect(page.getByText('Letzte Sicherung: 15.06.2026, 18:00 Uhr')).toBeVisible();

  await button(page, 'Alle Daten löschen').click();
  await button(page, 'Weiter').click();
  await Promise.all([page.waitForEvent('load'), button(page, 'Endgültig löschen').click()]);
  await tab(page, 'Kalender');
  await expect(page.locator('[data-date="2026-06-12"]')).not.toContainText('7:30');

  await tab(page, 'Einstellungen');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'kaputt.json', mimeType: 'application/json', buffer: json.subarray(0, 300) });
  await expect(page.getByText('Die Datei ist beschädigt')).toBeVisible();
  await input.setInputFiles({ name: 'gut.json', mimeType: 'application/json', buffer: json });
  await expect(page.locator('.facts')).toContainText('12.06.2026');
  await page.locator('.segmented').getByRole('button', { name: 'Ersetzen' }).click();
  await page.locator('.sheet-foot').getByRole('button', { name: 'Ersetzen' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await tab(page, 'Kalender');
  await expect(page.locator('[data-date="2026-06-12"]')).toContainText('7:30');
});

test('Suche, Schlagwörter und Profile', async ({ page }) => {
  await open(page, '2026-06-15', '18:00');
  await tab(page, 'Kalender');
  await addTimes(page, '2026-06-12', '07:00', '15:00');
  await page.getByLabel('Notiz').fill('Gaube eingedeckt');
  await page.getByLabel(/^Schlagwörter/).fill('Regie, Akkord');
  await saveSheet(page);
  await button(page, 'Suchen und filtern').click();
  await button(page, '#Regie').click();
  await expect(page.getByText('1 Tag gefunden, 7:30 Std. Arbeit')).toBeVisible();
  await page.getByRole('searchbox').fill('Ziegel');
  await expect(page.getByText('Kein Tag passt dazu.')).toBeVisible();
  await button(page, 'Schließen').click();
  await tab(page, 'Einstellungen');
  await button(page, /^Profile und Jobs/).click();
  await page.getByLabel('Weiteres Profil').fill('Nebenjob');
  await button(page, 'Hinzufügen').click();
  await page.getByRole('button', { name: /^Nebenjob Antippen/ }).click();
  await button(page, 'Schließen').click();
  await expect(page.locator('.top')).toContainText('Nebenjob');
  await tab(page, 'Kalender');
  await expect(page.locator('[data-date="2026-06-12"]')).not.toContainText('7:30');
});

test('Wöchentliche Erinnerung an die Sicherung: Später, Abbruch, Teilen', async ({ page }) => {
  // Teilen-Menü nachgestellt: erst bricht der Nutzer ab, dann speichert er
  await page.addInitScript(() => {
    const w = window as unknown as { cancel: boolean; shared: string[] };
    w.cancel = true;
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: { files: File[] }) => {
        if (!navigator.userActivation.isActive) throw new DOMException('', 'NotAllowedError');
        if (w.cancel) throw new DOMException('', 'AbortError');
        w.shared.push(d.files[0]!.name);
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  const hint = page.getByText('Sicherung fällig');
  const reopen = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  const last = async (text: string) => {
    await tab(page, 'Einstellungen');
    await expect(page.getByText(text)).toBeVisible();
    await tab(page, 'Zeiterfassung');
  };
  await open(page, '2026-06-01', '07:00');
  await reopen();
  await expect(hint).toHaveCount(0); // ohne Einträge gibt es nichts zu sichern
  await button(page, 'Start').click();
  await wait(page, 8);
  await reopen();
  await button(page, 'Stopp').click();
  await saveSheet(page);
  await expect(hint).toHaveCount(0); // erscheint nicht mitten in der Bedienung
  await reopen();
  await expect(page.getByText('Es gibt noch keine Sicherung.')).toBeVisible();

  // Start und Stopp bleiben sichtbar und bedienbar
  await expect(button(page, 'Start')).toBeInViewport({ ratio: 1 });
  await button(page, 'Start').click();
  await expect(hint).toBeVisible();
  await expect(button(page, 'Stopp')).toBeInViewport({ ratio: 1 });

  await button(page, 'Später').click();
  await expect(hint).toHaveCount(0);
  await wait(page, 8, 30); // 23:30 Uhr am selben Tag
  await reopen();
  await expect(hint).toHaveCount(0);
  await wait(page, 1); // nach Mitternacht
  await reopen();
  await expect(hint).toBeVisible();

  await button(page, 'Jetzt sichern').click();
  await expect(page.getByText('Abgebrochen, es wurde nichts gesichert')).toBeVisible();
  await expect(hint).toBeVisible();
  await last('Letzte Sicherung: noch keine');

  await page.evaluate(() => void ((window as unknown as { cancel: boolean }).cancel = false));
  await button(page, 'Jetzt sichern').click();
  await expect(hint).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['DTime_Sicherung_2026-06-02_00-30.json']);
  await last('Letzte Sicherung: 02.06.2026');

  await wait(page, 7 * 24 - 1);
  await reopen();
  await expect(hint).toHaveCount(0);
  await wait(page, 2);
  await reopen();
  await expect(hint).toBeVisible();
  await expect(page.locator('.banner')).toContainText('Letzte Sicherung: 02.06.2026');
});

for (const [name, width, height, font] of [['iPhone SE', 320, 568, 17], ['iPhone 15', 393, 852, 17], ['große Schrift', 393, 852, 26]] as const) {
  test(`Tippflächen und Breite: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '2026-06-15', '18:00');
    await page.evaluate((f) => (document.documentElement.style.fontSize = `${f}px`), font);
    await button(page, 'Start').click();
    await expect(button(page, 'Stopp')).toBeVisible();
    const check = async (where: string) => {
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        for (const box of document.querySelectorAll('main, .sheet-body')) {
          if (box.scrollWidth > box.clientWidth + 1) out.push(`${box.className} zu breit: ${box.scrollWidth} statt ${box.clientWidth}`);
        }
        for (const b of document.querySelectorAll('button')) {
          const r = b.getBoundingClientRect();
          if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`${b.textContent || b.ariaLabel}: ${Math.round(r.width)}×${Math.round(r.height)}`);
          if (b.scrollWidth > b.clientWidth + 2 && !b.closest('.nav')) out.push(`abgeschnitten: ${b.textContent}`);
        }
        return out;
      });
      expect(problems, where).toEqual([]);
    };
    for (const t of TABS) {
      await tab(page, t);
      await expect(page.locator('main')).toBeVisible();
      await check(t);
    }
    // die wichtigsten Fenster
    const close = async () => {
      await button(page, 'Schließen').click();
      await expect(page.locator('dialog')).toHaveCount(0);
    };
    await button(page, /^Wöchentliche Sollstunden/).click();
    await check('Sollstunden');
    await close();
    await tab(page, 'Kalender');
    await openDay(page, '2026-06-12');
    await button(page, 'Zeiten nachtragen').click();
    await check('Tag');
    await button(page, 'Schließen').click();
    await button(page, 'Verwerfen').click();
    await tab(page, 'Übersicht');
    await button(page, /^Überstundenstand/).click();
    await check('Überstunden');
    await close();
    await tab(page, 'Zeiterfassung');
    await button(page, /^Abwesenheit/).click();
    await check('Abwesenheit');
    await button(page, 'Krankheitstag').click();
    await button(page, 'Mehrere Tage').click();
    await check('Mehrere Tage');
    await close();
    await button(page, 'Stopp').click();
    await page.locator('.tile-pause').click();
    await button(page, /Zeiten ändern/).click();
    await check('Stopp');
  });
}

test('Halber Feiertag mit halbem Urlaub: eintragen, Kalender, Übersicht', async ({ page }) => {
  await open(page, '2026-12-23', '08:00');
  await page.getByRole('navigation').getByRole('button', { name: 'Kalender' }).click();
  await page.locator('[data-date="2026-12-24"]').click();
  await button(page, 'Feiertag').click();
  await button(page, '½ + Urlaub').click();
  await button(page, 'Speichern').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.locator('[data-date="2026-12-24"]')).toContainText('½ Feiertag + ½ Urlaub');
  await page.getByRole('navigation').getByRole('button', { name: 'Zeiterfassung' }).click();
  await button(page, /^Abwesenheit/).click();
  await button(page, 'Urlaub').click();
  await button(page, 'Halber Tag').click();
  await button(page, '1 Tag eintragen').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByText('Heute sind 3:45 Std. geplant')).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Übersicht' }).click();
  await expect(page.locator('.stat', { hasText: 'Urlaubstage' }).locator('strong')).toHaveText('1');
});

test('Sollstunden: Beginn als KW, Ende als Datum', async ({ page }) => {
  await open(page, '2026-06-15', '18:00');
  await tab(page, 'Einstellungen');
  const row = button(page, /^Wöchentliche Sollstunden/);
  await row.click();
  await page.getByRole('group', { name: 'Bis: KW oder Datum' }).getByRole('button', { name: 'Datum' }).click();
  await expect(page.getByLabel('Bis Tag')).toHaveValue('29');
  await page.getByLabel('Bis Monat').selectOption('Okt');
  await page.getByLabel('Bis Tag').selectOption('31.');
  await expect(page.getByText('vom 20.04.2026 bis 31.10.2026')).toBeVisible();
  await expect(page.getByText('Lücke: 01.11.2026')).toBeVisible();
  await expect(button(page, 'Speichern')).toBeDisabled();
  await button(page, 'Winter passend anschließen').click();
  await expect(page.getByText('Lücke')).toHaveCount(0);
  await saveSheet(page);
  await row.click();
  await button(page, 'Winter').click();
  await expect(page.getByLabel('Von Tag')).toHaveValue('1');
  await expect(page.getByLabel('Von Monat')).toHaveValue('11');
  await expect(page.getByLabel('Bis KW', { exact: true })).toHaveValue('16');
});
