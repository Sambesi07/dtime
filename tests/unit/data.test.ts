import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluate, planAbsence, totals } from '../../src/core/calc';
import { backupDue, mergeBackup, parseBackup, snoozeUntil, toBackup } from '../../src/core/backup';
import { parseTags, toBlockDraft, type BlockDraft, type DayDraft } from '../../src/core/draft';
import { allTimesCsv, fileSafe, monthReport, reportCsv, yearReport } from '../../src/core/report';
import { clock, dateOf, toUtc } from '../../src/core/time';
import { freshData, type AppData } from '../../src/core/types';
import { MIGRATIONS, openWith } from '../../src/data/db';
import * as store from '../../src/data/store';
import { buildPdf } from '../../src/pdf/pdf';

const P = 'default';
const at = (date: string, time: string) => vi.setSystemTime(toUtc(date, time));
const s = () => store.getState()!;
const ev = () => evaluate(s(), s().meta.activeProfileId, dateOf(Date.now()));
const block = (from: string, to: string, o: Partial<BlockDraft> = {}): BlockDraft => ({
  key: from, entry: null, from, to, nextDay: false, pauseMin: 30, location: '', ...o,
});
const draft = (o: Partial<DayDraft> = {}): DayDraft => ({ blocks: [], kind: null, weather: 'none', weatherMin: 0, note: '', tags: [], ...o });
const day = (date: string) => s().days.find((d) => d.date === date);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-06-01', '06:00');
  await store.refresh();
  await store.wipe();
});
afterEach(() => void vi.useRealTimers());

describe('Zeiterfassung speichern', () => {
  it('Start, Pause, Fortsetzen, Stopp, Speichern ohne doppelten Pausenabzug', async () => {
    await store.setLocation('  Dach  Müller ');
    at('2026-06-01', '07:00');
    await store.startWork();
    at('2026-06-01', '09:00');
    await store.togglePause();
    at('2026-06-01', '09:20');
    await store.togglePause();
    at('2026-06-01', '15:00');
    await store.stopWork();
    expect(store.recordedPause(s().running!, Date.now())).toBe(20);
    at('2026-06-01', '18:00'); // Fenster bleibt lange offen, die Endzeit steht fest
    await store.saveStopped({ dayPause: 20, rest: false });
    expect(s().running).toBeNull();
    expect(ev().day('2026-06-01')).toMatchObject({ gross: 480, pause: 20, net: 460, locations: ['Dach Müller'], edited: false });
  });
  it('verhindert doppeltes Starten, auch gleichzeitig', async () => {
    const r = await Promise.allSettled([store.startWork(), store.startWork()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    await expect(store.startWork()).rejects.toThrow('läuft bereits');
  });
  it('Weiterarbeiten nimmt den Stopp zurück und lässt eine offene Pause offen', async () => {
    await store.startWork();
    await store.togglePause();
    await store.stopWork();
    await store.continueWork();
    expect(s().running).toMatchObject({ stoppedAt: null });
    expect(s().running!.breaks[0]!.end).toBeNull();
  });
  it('zweiter Block am selben Tag bucht nur die zusätzliche Pause', async () => {
    at('2026-06-01', '07:00');
    await store.startWork();
    at('2026-06-01', '11:00');
    await store.stopWork();
    await store.saveStopped({ dayPause: 30, rest: false });
    at('2026-06-01', '12:00');
    await store.startWork();
    at('2026-06-01', '16:00');
    await store.stopWork();
    await store.saveStopped({ dayPause: 45, rest: false });
    expect(s().entries.map((e) => e.pauseMin).sort()).toEqual([15, 30]);
    expect(ev().day('2026-06-01').net).toBe(435);
  });
  it('vergessener Stopp lässt sich korrigieren und wird als bearbeitet geführt', async () => {
    at('2026-06-01', '07:00');
    await store.startWork();
    at('2026-06-02', '06:30');
    await expect(store.correctRunning({ start: s().running!.start, end: toUtc('2026-06-01', '06:00') })).rejects.toThrow('nicht nach dem Beginn');
    await store.correctRunning({ start: s().running!.start, end: toUtc('2026-06-01', '15:30') });
    await store.saveStopped({ dayPause: 30, rest: false });
    expect(ev().day('2026-06-01')).toMatchObject({ net: 480, edited: true });
    expect(day('2026-06-01')!.history[0]).toMatchObject({ field: 'Ende', old: 'nicht gestoppt', new: '15:30', at: toUtc('2026-06-02', '06:30') });
  });
  it('Rest Schlechtwetter wird mit dem Stopp gespeichert', async () => {
    at('2026-06-01', '07:00');
    await store.startWork();
    at('2026-06-01', '12:00');
    await store.stopWork();
    await store.saveStopped({ dayPause: 0, rest: true });
    expect(ev().day('2026-06-01')).toMatchObject({ net: 300, weather: 150, overtime: 0 });
  });
});

describe('Tag bearbeiten', () => {
  beforeEach(() => at('2026-06-10', '18:00'));
  it('trägt nach, ändert und löscht mit altem und neuem Wert', async () => {
    await store.saveDay('2026-06-09', draft({ blocks: [block('07:00', '15:00')], note: ' Gerüst ', tags: parseTags('First, first; #Gaube') }));
    const e = s().entries[0]!;
    expect(day('2026-06-09')).toMatchObject({ note: 'Gerüst', tags: ['First', 'Gaube'] });
    expect(day('2026-06-09')!.history).toHaveLength(1);
    await store.saveDay('2026-06-09', draft({ blocks: [{ ...toBlockDraft(e), to: '16:00', pauseMin: 45 }] }));
    expect(day('2026-06-09')!.history.slice(1)).toMatchObject([{ field: 'Ende', old: '15:00', new: '16:00' }, { field: 'Pause', old: '0:30', new: '0:45' }]);
    await store.saveDay('2026-06-09', draft());
    expect(s().entries).toHaveLength(0);
    expect(day('2026-06-09')!.history.at(-1)).toMatchObject({ field: 'Zeiteintrag gelöscht', old: '07:00–16:00, Pause 0:45' });
  });
  it('lehnt Ende vor Beginn ab, erlaubt aber Ende am Folgetag', async () => {
    await expect(store.saveDay('2026-06-08', draft({ blocks: [block('22:00', '06:00')] }))).rejects.toThrow('nicht nach dem Beginn');
    expect(s().entries).toHaveLength(0);
    await store.saveDay('2026-06-08', draft({ blocks: [block('22:00', '06:00', { nextDay: true })] }));
    expect(ev().day('2026-06-08').net).toBe(450);
    await expect(store.saveDay('2026-06-09', draft({ blocks: [block('05:00', '08:00')] }))).rejects.toThrow('überschneidet');
  });
  it('unveränderte Zeiten behalten Sekunden und erzeugen keinen Verlauf', async () => {
    at('2026-06-10', '07:00');
    vi.setSystemTime(Date.now() + 42_000);
    await store.startWork();
    at('2026-06-10', '15:00');
    await store.stopWork();
    await store.saveStopped({ dayPause: 30, rest: false });
    const e = s().entries[0]!;
    await store.saveDay('2026-06-10', draft({ blocks: [toBlockDraft(e)], note: 'x' }));
    expect(s().entries[0]!.start).toBe(e.start);
    expect(ev().day('2026-06-10').edited).toBe(false);
  });
  it('Freizeitausgleich setzen und zurücknehmen', async () => {
    await store.saveDay('2026-06-09', draft({ kind: 'ausgleich' }));
    expect(ev().day('2026-06-09').status).toBe('ausgleich');
    expect(ev().balanceAt('2026-06-10')).toBe(-450);
    await store.saveDay('2026-06-09', draft({ kind: 'urlaub' }));
    expect(ev().balanceAt('2026-06-10')).toBe(0);
    expect(s().adjustments).toHaveLength(0);
  });
  it('Abwesenheit überschreibt nur mit Bestätigung und nie Arbeitszeiten', async () => {
    await store.saveDay('2026-06-10', draft({ blocks: [block('07:00', '10:00', { pauseMin: 0 })] }));
    const plan = planAbsence(ev(), '2026-06-10', 2, 'krank', () => 'Arbeit');
    expect(await store.applyAbsence(plan, 'krank', false)).toBe(1);
    expect(day('2026-06-10')!.kind).toBeNull();
    expect(await store.applyAbsence(plan, 'krank', true)).toBe(2);
    expect(ev().day('2026-06-10')).toMatchObject({ net: 180, credit: 270, kind: 'krank' });
  });
});

describe('Verwaltung', () => {
  it('Arbeitsorte ohne Doppelte, Einträge behalten alten Ort', async () => {
    at('2026-06-10', '18:00');
    await store.saveDay('2026-06-09', draft({ blocks: [block('07:00', '15:00', { location: 'Kirche' })] }));
    await store.setLocation('KIRCHE');
    expect(s().places).toHaveLength(1);
    await store.savePlace(s().places[0]!.id, 'Dom');
    expect(s().meta.currentLocation).toBe('Dom');
    expect(s().entries[0]!.location).toBe('Kirche');
    await expect(store.savePlace(null, 'dom')).rejects.toThrow('schon');
  });
  it('Profile haben getrennte Zeiten und lassen sich nicht während der Erfassung wechseln', async () => {
    await store.addProfile('Nebenjob');
    const other = s().profiles.find((p) => p.name === 'Nebenjob')!;
    await store.startWork();
    await expect(store.switchProfile(other.id)).rejects.toThrow('Stoppe');
    await store.discardRunning();
    await store.switchProfile(other.id);
    at('2026-06-02', '18:00');
    await store.saveDay('2026-06-01', draft({ blocks: [block('07:00', '15:00')] }));
    expect(evaluate(s(), P, '2026-06-02').day('2026-06-01').net).toBe(0);
    await store.switchProfile(P);
    await store.deleteProfile(other.id);
    expect(s().entries).toHaveLength(0);
  });
});

describe('Schema und Migration', () => {
  it('neue Version behält vorhandene Daten', async () => {
    const v1 = await openWith('migration', MIGRATIONS);
    await v1.put('places', { id: 'x', name: 'Größe', lastUsed: 1 });
    v1.close();
    const v2 = await openWith('migration', [...MIGRATIONS, async (_db, tx) => {
      const p = await tx.objectStore('places').get('x');
      await tx.objectStore('places').put({ ...p!, lastUsed: 2 });
    }]);
    expect(v2.version).toBe(MIGRATIONS.length + 1);
    expect(await v2.get('places', 'x')).toEqual({ id: 'x', name: 'Größe', lastUsed: 2 });
    v2.close();
  });
});

async function fill(): Promise<void> {
  at('2026-06-20', '18:00');
  await store.saveMeta({ personName: 'Jürgen Größmann-Łukasz' });
  await store.saveDay('2026-06-01', draft({ blocks: [block('07:00', '16:00', { location: 'Dachstuhl; „Süd“' })] }));
  await store.saveDay('2026-06-02', draft({ blocks: [block('07:00', '12:00', { pauseMin: 0, location: '=1+1' })], weather: 'rest', note: 'Sturm\nböig' }));
  await store.saveDay('2026-06-03', draft({ kind: 'krank' }));
  await store.saveDay('2026-06-05', draft({ blocks: [block('07:00', '13:00', { pauseMin: 0 })] }));
  await store.addAdjustment({ date: '2026-06-10', type: 'ausbezahlt', minutes: 30, note: '' });
}

describe('Sicherung', () => {
  it('vollständige Wiederherstellung', async () => {
    await fill();
    const before: AppData = structuredClone(s());
    const json = toBackup(before, Date.now());
    await store.wipe();
    expect(s().entries).toHaveLength(0);
    await store.restoreBackup(parseBackup(json).data, 'replace');
    const strip = (d: AppData) => ({ ...d, meta: d.meta.personName });
    expect(strip(s())).toEqual(strip(before));
  });
  it('weist beschädigte Dateien ab, ohne etwas zu ändern', async () => {
    await fill();
    const json = toBackup(s(), Date.now());
    const broken = (fn: (o: any) => void) => {
      const o = JSON.parse(json);
      fn(o);
      return JSON.stringify(o);
    };
    expect(() => parseBackup(json.slice(0, 500))).toThrow('beschädigt');
    expect(() => parseBackup('{"a":1}')).toThrow('keine DTime-Sicherung');
    expect(() => parseBackup(broken((o) => (o.format = 99)))).toThrow('neueren');
    expect(() => parseBackup(broken((o) => (o.data.entries[0].end = 5)))).toThrow('Zeiteintrag 1');
    expect(() => parseBackup(broken((o) => (o.data.days[0].date = '2026-02-30')))).toThrow('Tag 1');
    expect(() => parseBackup(broken((o) => delete o.data.schedules))).toThrow('Sollstunden');
    expect(() => parseBackup(broken((o) => (o.data.entries[0].profileId = 'fremd')))).toThrow('Zeiteintrag 1');
    expect(s().entries).toHaveLength(3);
  });
  it('Zusammenführen: neuere Fassung gewinnt, nichts doppelt', async () => {
    await fill();
    const old = structuredClone(s());
    const e = s().entries.find((x) => x.date === '2026-06-01')!;
    at('2026-06-21', '10:00');
    await store.saveDay('2026-06-01', draft({ blocks: [{ ...toBlockDraft(e), to: '17:00' }] }));
    const fremd = { ...e, id: 'neu', date: '2026-06-11', start: toUtc('2026-06-11', '07:00'), end: toUtc('2026-06-11', '15:00') };
    const twin = { ...old.entries.find((x) => x.date === '2026-06-02')!, id: 'zwilling' };
    const r = mergeBackup(s(), { ...old, entries: [...old.entries, fremd, twin] });
    expect(r).toMatchObject({ added: 1, updated: 0, overlapping: 0 });
    expect(clock(r.data.entries.find((x) => x.id === e.id)!.end)).toBe('17:00');
    expect(r.data.entries).toHaveLength(4);
  });
});

describe('Exporte', () => {
  it('CSV für deutsches Excel', async () => {
    await fill();
    const m = monthReport(ev(), '2026-06-01', null);
    const csv = reportCsv([m], s().meta.personName, m.totals);
    const lines = csv.split('\r\n');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines[0]).toBe('\uFEFFStundennachweis;Jürgen Größmann-Łukasz');
    expect(lines[2]).toBe('23;01.06.2026;Mo;07:00;16:00;0:30;8:30;8,50;7:30;7,50;1:00;1,00;0:00;0,00;Arbeit;"Dachstuhl; „Süd“";ja;;');
    expect(csv).toContain("12:00;0:00;5:00;5,00;7:30;7,50;0:00;0,00;2:30;2,50;Arbeit + Schlechtwetter;'=1+1;ja;\"Sturm\nböig\"");
    expect(csv).toContain('05.06.2026;Fr;07:00;13:00;0:00;6:00;6,00;7:30;7,50;-1:30;-1,50');
    expect(lines.at(-2)).toBe(';Summe;;;;0:30;19:30;19,50;30:00;30,00;-0:30;-0,50;2:30;2,50;Krank 1, Urlaub 0;;;;');
    expect(allTimesCsv([ev()], null, (e) => e.today).split('\r\n').filter((l) => l.startsWith('Hauptjob'))).toHaveLength(4);
    expect(fileSafe('Jürgen Größmann-Łukasz')).toBe('Juergen-Groessmann-Lukasz');
  });

  it.each(['month', 'year'] as const)('PDF (%s): Werte, Name, Umlaute, Summen, Unterschriften', async (mode) => {
    await fill();
    const e = ev();
    const y = yearReport(e, '2026', null);
    const month = y.months[5]!;
    const isMonth = mode === 'month';
    const doc = buildPdf(
      {
        mode,
        title: isMonth ? month.title : 'Jahr 2026',
        from: isMonth ? month.from : '2026-01-01',
        to: isMonth ? month.to : '2026-12-31',
        person: s().meta.personName,
        profile: '',
        created: '2026-06-20',
        months: isMonth ? [month] : y.months,
        totals: isMonth ? month.totals : y.totals,
        balance: month.balance,
      },
      {
        regular: readFileSync('src/fonts/Barlow_400Regular.ttf').toString('base64'),
        bold: readFileSync('src/fonts/Barlow_600SemiBold.ttf').toString('base64'),
        logo: new Uint8Array(readFileSync('src/pdf/logo-print.png')),
      },
    );
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await getDocument({ data: bytes }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const c = await (await pdf.getPage(i)).getTextContent();
      pages.push(c.items.map((x) => ('str' in x ? x.str : '')).join('|'));
    }
    const text = pages.join('\n');
    expect(pdf.numPages).toBe(isMonth ? 1 : 2);
    for (const t of ['Jürgen Größmann-Łukasz', 'Überstunden', '19:30 (19,50)', '2:30 (2,50)', '−0:30 (−0,50)', '−1:00 (−1,00)', 'Unterschrift Arbeitnehmer', 'Unterschrift Arbeitgeber', `Seite 1 von ${pdf.numPages}`, 'Krankheitstag *', '01.06.2026']) {
      expect(text, t).toContain(t);
    }
    expect(totals(e.range('2026-06-01', '2026-06-30')).net).toBe(1170);
  });
});

it('frische Daten sind gültig', () => {
  expect(() => parseBackup(toBackup(freshData(1), 1))).not.toThrow();
});

describe('Erinnerung an die Sicherung', () => {
  it('fällig ohne Sicherung oder nach mehr als 7 Tagen, „Später“ gilt bis Mitternacht', async () => {
    const now = () => Date.now();
    expect(backupDue(s(), now())).toBe(false);
    await store.saveDay('2026-06-01', draft({ kind: 'krank' }));
    expect(backupDue(s(), now())).toBe(true);
    await store.saveMeta({ backupSnoozedUntil: snoozeUntil(now()) });
    expect(backupDue(s(), toUtc('2026-06-01', '23:59'))).toBe(false);
    expect(backupDue(s(), toUtc('2026-06-02', '00:00'))).toBe(true);
    await store.saveMeta({ lastBackupAt: toUtc('2026-06-02', '08:00') });
    expect(backupDue(s(), toUtc('2026-06-09', '08:00'))).toBe(false);
    expect(backupDue(s(), toUtc('2026-06-09', '08:01'))).toBe(true);
    // Umstellung auf Winterzeit: der Tag hat 25 Stunden
    expect(snoozeUntil(toUtc('2026-10-25', '01:00'))).toBe(toUtc('2026-10-26', '00:00'));
  });
});

describe('Halbe Feiertage und Urlaubstage', () => {
  // 24.12.2026 ist ein Donnerstag mit 7:30 Std. Soll
  const eve = '2026-12-24';
  it('halber Feiertag: Hälfte angerechnet, andere Hälfte gearbeitet', async () => {
    at('2026-12-28', '18:00');
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'arbeit' }));
    expect(ev().day(eve)).toMatchObject({ credit: 225, overtime: 0, workSoll: 225, missing: true });
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'arbeit', blocks: [block('07:00', '10:45', { pauseMin: 0 })] }));
    expect(ev().day(eve)).toMatchObject({ net: 225, credit: 225, overtime: 0, sollCounted: 450, missing: false });
    const [e] = s().entries;
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'arbeit', blocks: [{ ...toBlockDraft(e!), to: '12:00' }] }));
    expect(ev().day(eve).overtime).toBe(75);
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'arbeit', weather: 'rest', blocks: [{ ...toBlockDraft(e!), to: '09:00' }] }));
    expect(ev().day(eve)).toMatchObject({ net: 120, weather: 105, overtime: 0 });
    expect(totals(ev().range(eve, eve))).toMatchObject({ feiertag: 0.5, urlaub: 0, workDays: 1 });
  });
  it('halber Urlaub und halber Feiertag mit halbem Urlaub zählen je 0,5 Urlaubstage', async () => {
    await store.saveDay('2026-12-23', draft({ kind: 'urlaub', half: 'arbeit' }));
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'urlaub' }));
    expect(ev().day('2026-12-23')).toMatchObject({ credit: 225, workSoll: 225 });
    expect(ev().day(eve)).toMatchObject({ credit: 450, overtime: 0 });
    expect(totals(ev().range('2026-12-23', eve))).toMatchObject({ urlaub: 1, feiertag: 0.5 });
    const csv = reportCsv([monthReport(ev(), '2026-12-01', null)], 'Max', totals(ev().range(eve, eve)));
    expect(csv).toContain('½ Feiertag + ½ Urlaub');
    expect(csv).toContain('Urlaub 0,5');
  });
  it('Urlaub über mehrere Tage ergänzt halbe Feiertage und lässt ganze stehen', async () => {
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'arbeit' }));
    await store.saveDay('2026-12-25', draft({ kind: 'feiertag' }));
    const plan = planAbsence(ev(), '2026-12-23', 3, 'urlaub', () => '');
    expect(await store.applyAbsence(plan, 'urlaub', false)).toBe(3);
    expect(day(eve)).toMatchObject({ kind: 'feiertag', half: 'urlaub' });
    expect(day('2026-12-25')).toMatchObject({ kind: 'feiertag', half: null });
    expect(totals(ev().range('2026-12-23', '2026-12-28')).urlaub).toBe(2.5);
  });
  it('halber Urlaub lässt sich zu schon erfasster Arbeit eintragen, mit Verlauf und Sicherung', async () => {
    at('2026-06-09', '18:00');
    await store.saveDay('2026-06-09', draft({ blocks: [block('07:00', '10:45', { pauseMin: 0 })] }));
    const plan = planAbsence(ev(), '2026-06-09', 1, 'urlaub', () => '', 'arbeit');
    expect(await store.applyAbsence(plan, 'urlaub', false, 'arbeit')).toBe(1);
    expect(ev().day('2026-06-09')).toMatchObject({ status: 'work', net: 225, overtime: 0 });
    await store.saveDay('2026-06-09', draft({ kind: 'urlaub', blocks: s().entries.map(toBlockDraft) }));
    expect(day('2026-06-09')!.history.at(-1)).toMatchObject({ old: '½ Urlaub', new: 'Urlaub' });
    await store.saveDay(eve, draft({ kind: 'feiertag', half: 'urlaub' }));
    const back = parseBackup(toBackup(s(), Date.now())).data;
    expect(back.days.find((d) => d.date === eve)).toMatchObject({ kind: 'feiertag', half: 'urlaub' });
  });
  it('Sicherung behält Zeiträume mit Datum und lehnt ungültige ab', async () => {
    const { id: _, updatedAt: __, ...rest } = s().schedules[0]!;
    const summerWeeks = { from: 17, to: 44, toDay: '10-31' };
    await store.saveSchedule({ ...rest, summerWeeks, winterWeeks: { from: 45, to: 16, fromDay: '11-01' } });
    const text = toBackup(s(), Date.now());
    expect(parseBackup(text).data.schedules[0]!.summerWeeks).toEqual(summerWeeks);
    expect(() => parseBackup(text.replace('10-31', '13-31'))).toThrow('beschädigt');
  });
  it('ältere Sicherungen ohne halbe Tage bleiben lesbar', async () => {
    await store.saveDay(eve, draft({ kind: 'feiertag' }));
    const old = JSON.parse(toBackup(s(), Date.now()));
    old.format = 1;
    for (const d of old.data.days) delete d.half;
    expect(parseBackup(JSON.stringify(old)).data.days[0]).toMatchObject({ kind: 'feiertag', half: null });
  });
});
