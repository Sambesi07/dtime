/** Zeilen für Stundennachweis, PDF und CSV aus einer gemeinsamen Quelle */
import { totals, type DayResult, type Evaluation, type Totals } from './calc';
import { dec, deDate, hm, MONTHS, num, statusLabel, WEEKDAYS_SHORT } from './format';
import { clock, dateOf, isoWeek, monthEnd, weekday, yearEnd, type ISODate } from './time';
import type { Running } from './types';

export interface ReportRow {
  date: ISODate;
  week: number;
  weekday: string;
  begins: string[];
  ends: string[];
  day: DayResult;
  type: string;
  location: string;
  edited: boolean;
}

export function toRow(d: DayResult, running: Running | null): ReportRow {
  const begins = d.entries.map((e) => clock(e.start));
  const ends = d.entries.map((e) => clock(e.end) + (dateOf(e.end) !== e.date ? ' (+1)' : ''));
  if (d.running && running) {
    begins.push(clock(running.start));
    ends.push(running.stoppedAt === null ? 'läuft' : 'offen');
  }
  return {
    date: d.date,
    week: isoWeek(d.date).week,
    weekday: WEEKDAYS_SHORT[weekday(d.date)]!,
    begins,
    ends,
    day: d,
    type: statusLabel(d),
    location: d.locations.join(', '),
    edited: d.edited,
  };
}

export const isFilled = (d: DayResult): boolean =>
  d.entries.length > 0 || d.running || d.kind !== null || d.weather > 0 || d.timeOff > 0;

export interface MonthReport {
  from: ISODate;
  to: ISODate;
  title: string;
  rows: ReportRow[];
  totals: Totals;
  /** Überstundenstand am Monatsende, höchstens bis heute */
  balance: number;
}

export function monthReport(ev: Evaluation, from: ISODate, running: Running | null): MonthReport {
  const to = monthEnd(from);
  const days = ev.range(from, to);
  return {
    from,
    to,
    title: `${MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`,
    rows: days.map((d) => toRow(d, running)),
    totals: totals(days),
    balance: ev.balanceAt(to < ev.today ? to : ev.today),
  };
}

export function yearReport(ev: Evaluation, year: string, running: Running | null): { months: MonthReport[]; totals: Totals; balance: number } {
  const months = Array.from({ length: 12 }, (_, i) => monthReport(ev, `${year}-${String(i + 1).padStart(2, '0')}-01`, running));
  const end = yearEnd(`${year}-01-01`);
  return { months, totals: totals(ev.range(`${year}-01-01`, end)), balance: ev.balanceAt(end < ev.today ? end : ev.today) };
}

/* ---------- CSV für deutsches Excel ---------- */

const HEAD = [
  'KW', 'Datum', 'Wochentag', 'Beginn', 'Ende', 'Pause (Std:Min)', 'Netto (Std:Min)', 'Netto (dezimal)', 'Soll (Std:Min)', 'Soll (dezimal)',
  'Überstunden (Std:Min)', 'Überstunden (dezimal)', 'Schlechtwetter (Std:Min)', 'Schlechtwetter (dezimal)', 'Tagesart', 'Arbeitsort',
  'Bearbeitet', 'Notiz', 'Schlagwörter',
];

/** Freitext darf in Excel nicht als Formel ausgeführt werden */
const text = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const cell = (s: string): string => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const h = (m: number) => hm(m).replace('−', '-');
const d2 = (m: number) => dec(m, '-');

function rowCells(r: ReportRow): string[] {
  const d = r.day;
  return [
    String(r.week), deDate(r.date), r.weekday, r.begins.join(' / '), r.ends.join(' / '), h(d.pause), h(d.net), d2(d.net), h(d.soll), d2(d.soll),
    h(d.overtime), d2(d.overtime), h(d.weather), d2(d.weather), r.type, text(r.location), r.edited ? 'ja' : '',
    text(d.record?.note ?? ''), text((d.record?.tags ?? []).join(', ')),
  ];
}

const sumCells = (label: string, t: Totals): string[] => [
  '', label, '', '', '', h(t.pause), h(t.net), d2(t.net), h(t.soll), d2(t.soll), h(t.overtime), d2(t.overtime), h(t.weather), d2(t.weather),
  `Krank ${num(t.krank)}, Urlaub ${num(t.urlaub)}`, '', '', '', '',
];

const toCsv = (rows: string[][]): string => '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';

export function reportCsv(reports: MonthReport[], person: string, sum: Totals): string {
  return toCsv([
    ['Stundennachweis', text(person)],
    HEAD,
    ...reports.flatMap((m) => m.rows.map(rowCells)),
    sumCells('Summe', sum),
  ]);
}

/** Alle erfassten Tage aller Profile */
export function allTimesCsv(evs: Evaluation[], running: Running | null, lastDate: (ev: Evaluation) => ISODate): string {
  const rows = evs.flatMap((ev) =>
    ev
      .range(ev.trackFrom, lastDate(ev))
      .filter(isFilled)
      .map((d) => [text(ev.profile.name), ...rowCells(toRow(d, running?.profileId === ev.profile.id ? running : null))]),
  );
  return toCsv([['Profil', ...HEAD], ...rows]);
}

export const fileSafe = (s: string): string =>
  s
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ø/g, 'o').replace(/đ/g, 'd')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
