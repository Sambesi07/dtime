import { deDate } from './format';
import { addDays, dayNumber, fromDayNumber, isoWeek, weekday, weekStart, type ISODate } from './time';
import type { Schedule, WeekRange } from './types';

export type Season = 'sommer' | 'winter';

export function weekInRange(week: number, r: WeekRange): boolean {
  return r.from <= r.to ? week >= r.from && week <= r.to : week >= r.from || week <= r.to;
}

/** KW 53 gehört immer zum Winter. */
export function seasonOfWeek(week: number, s: Schedule): Season {
  if (week === 53) return 'winter';
  return weekInRange(week, s.summerWeeks) ? 'sommer' : 'winter';
}

/* ---------- Zeiträume mit Datum ---------- */

const usesDays = (...ranges: WeekRange[]): boolean => ranges.some((r) => r.fromDay || r.toDay);
const monday = (year: number, week: number): number => dayNumber(weekStart(`${year}-01-04`)) + (week - 1) * 7;
const lastWeek = (year: number): number => isoWeek(`${year}-12-28`).week;

const startIn = (r: WeekRange, year: number): number => (r.fromDay ? dayNumber(`${year}-${r.fromDay}`) : monday(year, r.from));
const endIn = (r: WeekRange, year: number): number => {
  // Ende Februar schließt den 29. ein
  if (r.toDay) return r.toDay === '02-28' ? dayNumber(`${year}-03-01`) - 1 : dayNumber(`${year}-${r.toDay}`);
  return monday(year, Math.min(r.to, lastWeek(year))) + 6;
};
/** Erster und letzter Tag des Zeitraums, der in diesem Jahr beginnt */
function span(r: WeekRange, year: number): [number, number] {
  const start = startIn(r, year);
  const end = endIn(r, year);
  return [start, end >= start ? end : endIn(r, year + 1)];
}
export const periodIn = (r: WeekRange, year: number): { from: ISODate; to: ISODate } => {
  const [a, b] = span(r, year);
  return { from: fromDayNumber(a), to: fromDayNumber(b) };
};

export function seasonOf(date: ISODate, s: Schedule): Season {
  if (!usesDays(s.summerWeeks)) return seasonOfWeek(isoWeek(date).week, s);
  const n = dayNumber(date);
  const year = Number(date.slice(0, 4));
  return [year - 1, year, year + 1].some((y) => {
    const [a, b] = span(s.summerWeeks, y);
    return n >= a && n <= b;
  })
    ? 'sommer'
    : 'winter';
}

const shift = (day: string, n: number): string => addDays(`2025-${day}`, n).slice(5);

/** Der Zeitraum, der lückenlos an `r` anschließt, mit derselben Angabe als KW oder Datum */
export const restOfYear = (r: WeekRange): WeekRange => ({
  from: r.to >= 52 ? 1 : r.to + 1,
  to: r.from === 1 ? 52 : r.from - 1,
  ...(r.toDay ? { fromDay: shift(r.toDay, 1) } : {}),
  ...(r.fromDay ? { toDay: shift(r.fromDay, -1) } : {}),
});

/** Die am Tag gültige Fassung der Sollstunden */
export function scheduleFor(date: ISODate, schedules: Schedule[]): Schedule {
  let best: Schedule | undefined;
  for (const s of schedules) {
    if (s.validFrom <= date && (!best || s.validFrom > best.validFrom)) best = s;
  }
  best ??= [...schedules].sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1))[0];
  if (!best) throw new Error('Keine Sollstunden vorhanden');
  return best;
}

export function targetFor(date: ISODate, schedules: Schedule[]): { soll: number; season: Season } {
  const s = scheduleFor(date, schedules);
  const season = seasonOf(date, s);
  return { soll: (season === 'sommer' ? s.summer : s.winter)[weekday(date)] ?? 0, season };
}

const listWeeks = (weeks: number[]): string => {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length; ) {
    let j = i;
    while (weeks[j + 1] === weeks[j]! + 1) j++;
    parts.push(i === j ? `KW ${weeks[i]}` : `KW ${weeks[i]} bis ${weeks[j]}`);
    i = j + 1;
  }
  return parts.join(', ');
};

/** Meldet Lücken und Überschneidungen der KW-Bereiche (KW 1 bis 52). Leer = in Ordnung. */
export function checkWeeks(summer: WeekRange, winter: WeekRange): string[] {
  const all = [summer.from, summer.to, winter.from, winter.to];
  if (all.some((w) => !Number.isInteger(w) || w < 1 || w > 53)) return ['Kalenderwochen müssen zwischen 1 und 53 liegen.'];
  const gaps: number[] = [];
  const overlaps: number[] = [];
  for (let w = 1; w <= 52; w++) {
    const s = weekInRange(w, summer);
    const v = weekInRange(w, winter);
    if (!s && !v) gaps.push(w);
    if (s && v) overlaps.push(w);
  }
  const out: string[] = [];
  if (gaps.length) out.push(`Lücke: ${listWeeks(gaps)} gehört weder zu Sommer noch zu Winter.`);
  if (overlaps.length) out.push(`Überschneidung: ${listWeeks(overlaps)} gehört zu Sommer und Winter.`);
  return out;
}

/**
 * Wie checkWeeks, aber auch für Zeiträume mit Datum. KW und Datum liegen jedes Jahr anders zueinander,
 * deshalb werden 28 Jahre geprüft. Danach wiederholt sich der Kalender.
 */
export function checkPeriods(summer: WeekRange, winter: WeekRange, year: number): string[] {
  if (!usesDays(summer, winter)) return checkWeeks(summer, winter);
  const years = Array.from({ length: 30 }, (_, i) => year - 1 + i);
  for (const r of [summer, winter]) {
    const lengths = years.map((y) => span(r, y)).map(([a, b]) => b - a);
    if (Math.max(...lengths) - Math.min(...lengths) > 20) return ['Beginn und Ende liegen zu dicht beieinander. Wähle für beide KW oder für beide Datum.'];
  }
  const first = dayNumber(`${year}-01-01`);
  const cover = new Uint8Array(28 * 366);
  [summer, winter].forEach((r, i) => {
    for (const y of years) {
      const [a, b] = span(r, y);
      for (let n = Math.max(a, first); n <= b && n - first < cover.length; n++) cover[n - first]! |= i + 1;
    }
  });
  const out: string[] = [];
  const report = (value: number, title: string, text: string) => {
    const hit = (i: number) => cover[i] === value && (value !== 0 || isoWeek(fromDayNumber(first + i)).week !== 53);
    // Der angefangene Rest nach 28 Jahren zählt nicht mit
    const end = dayNumber(`${year + 28}-01-01`) - first;
    let a = 0;
    while (a < end && !hit(a)) a++;
    if (a === end) return;
    let b = a;
    while (b + 1 < end && hit(b + 1)) b++;
    const [x, y] = [deDate(fromDayNumber(first + a)), deDate(fromDayNumber(first + b))];
    out.push(`${title}: ${a === b ? x : `${x} bis ${y}`} gehört ${text}.`);
  };
  report(0, 'Lücke', 'weder zu Sommer noch zu Winter');
  report(3, 'Überschneidung', 'zu Sommer und Winter');
  return out;
}
