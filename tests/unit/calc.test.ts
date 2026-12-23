import { describe, expect, it } from 'vitest';
import {
  breakMinutes,
  checkRange,
  computeDay,
  elapsedMs,
  evaluate,
  expectedEnd,
  overlaps,
  planAbsence,
  suggestPause,
  totals,
  type DayInput,
} from '../../src/core/calc';
import { checkPeriods, checkWeeks, periodIn, restOfYear, seasonOf, seasonOfWeek, targetFor } from '../../src/core/schedule';
import { addMonths, clock, dateOf, dayNumber, eachDay, isoWeek, monthEnd, toUtc, weekday } from '../../src/core/time';
import { dec, hm, parseDuration } from '../../src/core/format';
import { defaultSchedule, emptyDay, freshData, type AppData, type Entry, type Kind, type Running } from '../../src/core/types';

const P = 'default';
let n = 0;
const entry = (date: string, from: string, to: string, pauseMin = 30, next = false): Entry => {
  const start = toUtc(date, from);
  const endDate = next ? eachDay(date, '2100-01-01')[1]! : date;
  return { id: `e${n++}`, profileId: P, date, start, end: toUtc(endDate, to, start), breaks: [], pauseMin, location: '', createdAt: 0, updatedAt: 0 };
};
const data = (o: Partial<AppData> = {}): AppData => ({ ...freshData(toUtc('2026-01-01', '00:00')), ...o });
const day = (o: Partial<DayInput>) => computeDay({ date: '2026-06-01', soll: 450, season: 'sommer', entries: [], open: false, ...o });
const rec = (date: string, o: object) => ({ ...emptyDay(P, date), ...o });
const w = (from: string, to: string, pause = 0) => entry('2026-06-01', from, to, pause);

describe('Zeit in Europe/Berlin', () => {
  it('rechnet Ortszeit und UTC in Sommer und Winter um', () => {
    expect(new Date(toUtc('2026-01-15', '07:00')).toISOString()).toBe('2026-01-15T06:00:00.000Z');
    expect(new Date(toUtc('2026-07-15', '07:00')).toISOString()).toBe('2026-07-15T05:00:00.000Z');
    expect(clock(Date.parse('2026-07-15T05:00:59Z'))).toBe('07:00');
    expect(dateOf(Date.parse('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
  });
  it('Umstellung auf Sommerzeit: Nacht ist eine Stunde kürzer', () => {
    const e = entry('2026-03-28', '22:00', '06:00', 0, true);
    expect(computeDay({ date: e.date, soll: 0, season: 'winter', entries: [e], open: false }).net).toBe(7 * 60);
  });
  it('Umstellung auf Winterzeit: Nacht ist eine Stunde länger', () => {
    const e = entry('2026-10-24', '22:00', '06:00', 0, true);
    expect(computeDay({ date: e.date, soll: 0, season: 'sommer', entries: [e], open: false }).net).toBe(9 * 60);
  });
  it('behandelt fehlende und doppelte Stunde eindeutig', () => {
    expect(clock(toUtc('2026-03-29', '02:30'))).toBe('03:30');
    const first = toUtc('2026-10-25', '02:30');
    expect(new Date(first).toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(toUtc('2026-10-25', '02:10', first)).toBeGreaterThan(first);
  });
  it('kennt Schaltjahre', () => {
    expect(monthEnd('2028-02-10')).toBe('2028-02-29');
    expect(monthEnd('2026-02-10')).toBe('2026-02-28');
    expect(eachDay('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    const d = data({ entries: [entry('2028-02-29', '07:00', '15:00')] });
    expect(evaluate(d, P, '2028-03-10').day('2028-02-29').net).toBe(450);
  });
  it('ISO-Wochen und Wochentage', () => {
    expect(isoWeek('2026-12-28')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2027-01-03')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2027-01-04')).toEqual({ year: 2027, week: 1 });
    expect(isoWeek('2024-12-30')).toEqual({ year: 2025, week: 1 });
    expect(weekday('2026-12-22')).toBe(1);
    expect(addMonths('2026-01-31', -1)).toBe('2025-12-01');
    expect(dayNumber('1970-01-02')).toBe(1);
  });
});

describe('Arbeitszeit und Pausen', () => {
  it('zieht Pausen ab und wird nie negativ', () => {
    expect(day({ entries: [w('07:00', '15:00', 30)] })).toMatchObject({ gross: 480, pause: 30, net: 450, overtime: 0 });
    expect(day({ entries: [w('07:00', '07:10', 30)] }).net).toBe(0);
  });
  it('rechnet minutengenau nach angezeigter Uhrzeit', () => {
    const a = toUtc('2026-06-01', '07:00') + 59_000;
    const b = toUtc('2026-06-01', '15:01') + 1_000;
    expect(day({ entries: [{ start: a, end: b, pauseMin: 0 }] }).net).toBe(481);
  });
  it('berechnet mehrere Blöcke für den ganzen Tag', () => {
    const r = day({ entries: [w('07:00', '11:00', 30), w('12:00', '17:00', 0)] });
    expect(r).toMatchObject({ gross: 540, pause: 30, net: 510, overtime: 60 });
  });
  it('schlägt Standardpause oder erfasste Summe vor, nie beides', () => {
    expect(suggestPause({ recorded: 0, booked: 0, standard: 30 })).toBe(30);
    expect(suggestPause({ recorded: 12, booked: 0, standard: 30 })).toBe(12);
    expect(suggestPause({ recorded: 0, booked: 30, standard: 30 })).toBe(30);
    expect(suggestPause({ recorded: 15, booked: 30, standard: 30 })).toBe(45);
  });
  it('laufende Zeit entsteht aus Zeitstempeln, offene Pause steht still', () => {
    const start = toUtc('2026-06-01', '07:00');
    const r: Running = { id: 'current', profileId: P, start, stoppedAt: null, location: '', edits: [], breaks: [{ start: start + 3_600_000, end: start + 5_400_000 }] };
    expect(elapsedMs(r, start + 7_200_000)).toBe(5_400_000);
    r.breaks.push({ start: start + 7_200_000, end: null });
    expect(elapsedMs(r, start + 9_000_000)).toBe(5_400_000);
    expect(breakMinutes(r.breaks, start + 9_000_000)).toBe(60);
    expect(elapsedMs({ ...r, stoppedAt: start + 8_000_000 }, start + 99_000_000)).toBe(5_400_000);
  });
  it('voraussichtliches Ende = Start + Soll + Pause', () => {
    const start = toUtc('2026-06-01', '07:00');
    const base = { start, soll: 450, standardPause: 30, recorded: 0, bookedPause: 0, bookedGross: 0 };
    expect(clock(expectedEnd(base).at)).toBe('15:00');
    expect(clock(expectedEnd({ ...base, recorded: 45 }).at)).toBe('15:15');
    // vormittags 07:00–11:00 mit 30 min Pause, weiter ab 12:00: es fehlen 4 Std.
    const second = toUtc('2026-06-01', '12:00');
    expect(clock(expectedEnd({ ...base, start: second, bookedGross: 240, bookedPause: 30 }).at)).toBe('16:00');
  });
  it('Schicht über Mitternacht zählt zum Tag des Beginns', () => {
    const d = data({ entries: [entry('2026-06-01', '22:00', '06:00', 30, true)] });
    const ev = evaluate(d, P, '2026-06-10');
    expect(ev.day('2026-06-01').net).toBe(450);
    expect(ev.day('2026-06-02').net).toBe(0);
  });
  it('erkennt Ende vor Start, Zukunft und Überschneidung', () => {
    const at = (t: string) => toUtc('2026-06-01', t);
    expect(checkRange(at('15:00'), at('07:00'), at('20:00'))).toBe('reversed');
    expect(checkRange(at('07:00'), at('07:00'), at('20:00'))).toBe('reversed');
    expect(checkRange(at('07:00'), at('15:00'), at('12:00'))).toBe('future');
    expect(checkRange(at('07:00'), at('15:00'), at('20:00'))).toBeNull();
    expect(overlaps(w('07:00', '12:00'), w('11:59', '13:00'))).toBe(true);
    expect(overlaps(w('07:00', '12:00'), w('12:00', '13:00'))).toBe(false);
  });
});

describe('Schlechtwetter und Überstunden', () => {
  it('Rest Schlechtwetter: 5 Std. bei 7,5 Std. Soll ergibt 2,5 Std.', () => {
    const r = day({ entries: [w('07:00', '12:00')], record: { kind: null, weather: 'rest', weatherMin: 0 } });
    expect(r).toMatchObject({ net: 300, weather: 150, overtime: 0 });
  });
  it('Rest Schlechtwetter ist 0 bei erreichtem Soll', () => {
    const r = day({ entries: [w('07:00', '16:00')], record: { kind: null, weather: 'rest', weatherMin: 0 } });
    expect(r).toMatchObject({ weather: 0, overtime: 90 });
  });
  it('fester Schlechtwetter-Anteil erzeugt nie Überstunden', () => {
    const f = (weatherMin: number) => day({ entries: [w('07:00', '12:00')], record: { kind: null, weather: 'fixed', weatherMin } });
    expect(f(60)).toMatchObject({ weather: 60, overtime: -90 });
    expect(f(600)).toMatchObject({ weather: 150, overtime: 0 });
  });
  it.each<Kind>(['krank', 'urlaub', 'feiertag', 'schlechtwetter'])('%s rechnet das Tagessoll an', (kind) => {
    const r = day({ record: { kind, weather: 'none', weatherMin: 0 } });
    expect(r).toMatchObject({ credit: 450, overtime: 0, weather: kind === 'schlechtwetter' ? 450 : 0 });
  });
  it('Arbeit an Feiertag und freiem Wochenende ist vollständig Überstunde', () => {
    expect(day({ entries: [w('08:00', '12:00')], record: { kind: 'feiertag', weather: 'none', weatherMin: 0 } }).overtime).toBe(240);
    expect(day({ soll: 0, entries: [w('08:00', '12:00')] }).overtime).toBe(240);
  });
  it('Krank nach angefangener Arbeit erzeugt keine Plusstunden', () => {
    expect(day({ entries: [w('07:00', '10:00')], record: { kind: 'krank', weather: 'none', weatherMin: 0 } })).toMatchObject({ net: 180, credit: 270, overtime: 0 });
  });
  it('leere, laufende und zukünftige Tage erzeugen keine Minusstunden', () => {
    expect(day({}).overtime).toBe(0);
    expect(day({ open: true, entries: [w('07:00', '09:00')] }).overtime).toBe(0);
    const ev = evaluate(data(), P, '2026-06-10');
    expect(ev.day('2026-06-09').status).toBe('fehlt');
    expect(ev.day('2026-06-10').status).toBe('offen');
    expect(ev.day('2026-06-13').status).toBe('frei');
    expect(ev.day('2025-12-31').status).toBe('offen');
    expect(ev.balanceAt('2026-06-10')).toBe(0);
  });
  it('Freizeitausgleich zieht genau einmal vom Konto ab', () => {
    const d = data({ adjustments: [{ id: 'a', profileId: P, date: '2026-06-01', type: 'freizeit', minutes: 450, note: '', updatedAt: 0 }] });
    d.profiles[0]!.startBalanceMin = 600;
    const ev = evaluate(d, P, '2026-06-10');
    expect(ev.day('2026-06-01')).toMatchObject({ status: 'ausgleich', overtime: 0 });
    expect(ev.balanceAt('2026-05-31')).toBe(600);
    expect(ev.balanceAt('2026-06-10')).toBe(150);
  });
  it('Überstundenstand mit Anfangswert, Ergänzung und Auszahlung', () => {
    const adj = (date: string, type: 'ergaenzt' | 'ausbezahlt', minutes: number) => ({ id: date, profileId: P, date, type, minutes, note: '', updatedAt: 0 });
    const d = data({ entries: [entry('2026-06-01', '07:00', '16:00')], adjustments: [adj('2026-06-03', 'ergaenzt', 60), adj('2026-06-05', 'ausbezahlt', 100)] });
    d.profiles[0]!.startBalanceMin = -30;
    const ev = evaluate(d, P, '2026-06-10');
    expect(['2026-06-01', '2026-06-03', '2026-06-05'].map((x) => ev.balanceAt(x))).toEqual([30, 90, -10]);
  });
  it('Summen gehen auf: Netto + Anrechnung − Soll = Überstunden', () => {
    const d = data({
      entries: [entry('2026-06-01', '07:00', '16:00'), entry('2026-06-02', '07:00', '12:00', 0), entry('2026-06-06', '08:00', '10:00', 0)],
      days: [rec('2026-06-02', { weather: 'rest' }), rec('2026-06-03', { kind: 'krank' }), rec('2026-06-04', { kind: 'urlaub' })],
    });
    const t = totals(evaluate(d, P, '2026-06-20').range('2026-06-01', '2026-06-30'));
    expect(t).toMatchObject({ net: 930, weather: 150, krank: 1, urlaub: 1, overtime: 180 });
    expect(t.net + t.credit - t.soll).toBe(t.overtime);
    expect(t.missing).toBe(11);
  });
});

describe('Sollstunden, Sommer und Winter', () => {
  const s = defaultSchedule(P);
  it('KW-Bereiche über den Jahreswechsel, KW 53 ist Winter', () => {
    const seasons = [1, 16, 17, 48, 49, 52, 53].map((k) => seasonOfWeek(k, s));
    expect(seasons).toEqual(['winter', 'winter', 'sommer', 'sommer', 'winter', 'winter', 'winter']);
    expect(targetFor('2026-12-31', [s]).season).toBe('winter');
    expect(targetFor('2027-01-01', [s]).season).toBe('winter');
    expect(targetFor('2026-04-19', [s]).season).toBe('winter');
    expect(targetFor('2026-04-20', [s]).season).toBe('sommer');
  });
  it('meldet Lücken und Überschneidungen', () => {
    expect(checkWeeks(s.summerWeeks, s.winterWeeks)).toEqual([]);
    expect(checkWeeks({ from: 18, to: 48 }, { from: 49, to: 16 })[0]).toContain('Lücke: KW 17');
    expect(checkWeeks({ from: 15, to: 49 }, { from: 49, to: 16 })[0]).toContain('KW 15 bis 16, KW 49');
    expect(checkWeeks({ from: 0, to: 49 }, { from: 49, to: 16 })).toHaveLength(1);
  });
  it('„Gültig ab“ lässt abgeschlossene Monate unverändert', () => {
    const neu = { ...s, id: 'b', validFrom: '2026-07-01', summer: [480, 480, 480, 480, 360, 0, 0] };
    expect(targetFor('2026-06-30', [neu, s]).soll).toBe(450);
    expect(targetFor('2026-07-01', [neu, s]).soll).toBe(480);
    expect(targetFor('2026-07-03', [s, neu]).soll).toBe(360);
  });
});

describe('Sommer und Winter nach KW oder Datum', () => {
  const base = defaultSchedule(P);
  const mit = (summerWeeks: typeof base.summerWeeks) => ({ ...base, summerWeeks, winterWeeks: restOfYear(summerWeeks) });
  const kinds = {
    'KW bis Datum': { from: 17, to: 44, toDay: '10-31' },
    'Datum bis KW': { from: 14, to: 48, fromDay: '04-01' },
    'Datum bis Datum': { from: 14, to: 44, fromDay: '04-01', toDay: '10-31' },
  };
  it.each(Object.entries(kinds))('%s: anschließender Winter ohne Lücke und Überschneidung', (_, r) => {
    expect(checkPeriods(r, restOfYear(r), 2026)).toEqual([]);
    expect(checkPeriods(restOfYear(r), r, 2026)).toEqual([]);
  });
  it('nur KW: gleiches Ergebnis wie bisher, auch rückwärts angeschlossen', () => {
    expect(restOfYear(base.summerWeeks)).toEqual(base.winterWeeks);
    expect(restOfYear(base.winterWeeks)).toEqual(base.summerWeeks);
    expect(checkPeriods({ from: 18, to: 48 }, base.winterWeeks, 2026)[0]).toContain('Lücke: KW 17');
  });
  it('Grenztage stimmen, auch wenn der Sommer über den Jahreswechsel reicht', () => {
    const s = mit(kinds['KW bis Datum']);
    expect(['2026-04-19', '2026-04-20', '2026-10-31', '2026-11-01', '2026-12-31', '2027-01-01'].map((d) => seasonOf(d, s))).toEqual(['winter', 'sommer', 'sommer', 'winter', 'winter', 'winter']);
    const quer = mit({ from: 44, to: 9, fromDay: '11-01', toDay: '02-28' });
    expect(['2027-10-31', '2027-11-01', '2028-01-01', '2028-02-29', '2028-03-01'].map((d) => seasonOf(d, quer))).toEqual(['winter', 'sommer', 'sommer', 'sommer', 'winter']);
    expect(targetFor('2026-11-02', [{ ...s, winter: [420, 0, 0, 0, 0, 0, 0] }])).toEqual({ soll: 420, season: 'winter' });
  });
  it('eine KW gilt tagesgenau wie im KW-Vergleich', () => {
    const s = mit({ from: 17, to: 44, toDay: '10-31' });
    for (let y = 2020; y < 2048; y++) {
      const { from, to } = periodIn(s.summerWeeks, y);
      expect(to).toBe(`${y}-10-31`);
      expect(seasonOf(from, base)).toBe('sommer');
      expect(seasonOf(new Date(Date.parse(from) - 86_400_000).toISOString().slice(0, 10), base)).toBe('winter');
    }
  });
  it('meldet Lücken, Überschneidungen und unklare Zeiträume mit Datum', () => {
    const r = kinds['Datum bis Datum'];
    expect(checkPeriods(r, { from: 45, to: 13, fromDay: '11-03', toDay: '03-31' }, 2026)).toEqual(['Lücke: 01.11.2026 bis 02.11.2026 gehört weder zu Sommer noch zu Winter.']);
    expect(checkPeriods(r, { from: 45, to: 13, fromDay: '10-31', toDay: '03-31' }, 2026)).toEqual(['Überschneidung: 31.10.2026 gehört zu Sommer und Winter.']);
    // passt 2026 genau, in anderen Jahren nicht
    expect(checkPeriods({ from: 17, to: 48, fromDay: '04-20' }, base.winterWeeks, 2026).length).toBeGreaterThan(0);
    expect(checkPeriods({ from: 17, to: 17, toDay: '04-25' }, base.winterWeeks, 2026)[0]).toContain('zu dicht');
  });
});

describe('Mehrtägige Abwesenheit', () => {
  it('überspringt das Wochenende', () => {
    const plan = planAbsence(evaluate(data(), P, '2026-06-01'), '2026-06-05', 3, 'krank', () => '');
    expect(plan.filter((x) => x.action === 'set').map((x) => x.date)).toEqual(['2026-06-05', '2026-06-08', '2026-06-09']);
    expect(plan.filter((x) => x.action === 'free')).toHaveLength(2);
  });
  it('Urlaub verbraucht eingetragene Feiertage nicht', () => {
    const d = data({ days: [rec('2026-05-14', { kind: 'feiertag' })] });
    const plan = planAbsence(evaluate(d, P, '2026-05-01'), '2026-05-13', 3, 'urlaub', () => '');
    expect(plan.filter((x) => x.action === 'set').map((x) => x.date)).toEqual(['2026-05-13', '2026-05-15', '2026-05-18']);
    expect(plan.find((x) => x.date === '2026-05-14')!.action).toBe('holiday');
  });
  it('meldet vorhandene Einträge als Konflikt', () => {
    const d = data({ entries: [entry('2026-06-02', '07:00', '12:00')] });
    const plan = planAbsence(evaluate(d, P, '2026-06-03'), '2026-06-01', 2, 'urlaub', () => 'Arbeit');
    expect(plan[1]).toEqual({ date: '2026-06-02', action: 'conflict', existing: 'Arbeit' });
  });
});

describe('Anzeige', () => {
  it('formatiert Stunden, Minuten und dezimal', () => {
    expect([hm(450), hm(-90), hm(5, true), hm(0, true)]).toEqual(['7:30', '−1:30', '+0:05', '0:00']);
    expect([dec(450), dec(-90, '-'), dec(20)]).toEqual(['7,50', '-1,50', '0,33']);
  });
  it('liest Eingaben als Uhrformat und dezimal', () => {
    expect(['7:30', '7,5', '7.5', '8', '-1:15', 'abc', '7:75'].map(parseDuration)).toEqual([450, 450, 450, 480, -75, null, null]);
  });
});
