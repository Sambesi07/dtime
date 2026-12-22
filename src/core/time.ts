/** Datums- und Zeitfunktionen. Zeitpunkte sind UTC-Millisekunden, Kalendertage sind 'JJJJ-MM-TT' in Europe/Berlin. */

export type ISODate = string;

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
const ZONE = 'Europe/Berlin';

const zoneFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

export interface ZonedParts {
  date: ISODate;
  hour: number;
  minute: number;
  second: number;
}

export function berlin(ms: number): ZonedParts {
  const p: Record<string, number> = {};
  for (const part of zoneFormat.formatToParts(ms)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return {
    date: `${pad(p.year!, 4)}-${pad(p.month!)}-${pad(p.day!)}`,
    hour: p.hour!,
    minute: p.minute!,
    second: p.second!,
  };
}

export const dateOf = (ms: number): ISODate => berlin(ms).date;

/** Uhrzeit 'HH:MM' in Berlin */
export function clock(ms: number): string {
  const p = berlin(ms);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Berliner Ortszeit in UTC-Millisekunden.
 * Bei der doppelten Stunde im Herbst gilt die erste, außer sie läge vor `after`.
 * Die fehlende Stunde im Frühjahr wird um eine Stunde nach vorn geschoben.
 */
export function toUtc(date: ISODate, hhmm: string, after?: number): number {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const wall = dayNumber(date) * DAY + h * HOUR + m * MINUTE;
  const hits = [wall - 2 * HOUR, wall - HOUR].filter((t) => {
    const p = berlin(t);
    return p.date === date && p.hour === h && p.minute === m;
  });
  if (hits.length === 0) return wall - HOUR;
  if (after !== undefined && hits.length > 1 && hits[0]! <= after) return hits[1]!;
  return hits[0]!;
}

/** Tage seit 1970-01-01 */
export function dayNumber(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY;
}

export const fromDayNumber = (n: number): ISODate => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (date: ISODate, n: number): ISODate => fromDayNumber(dayNumber(date) + n);

export function isValidDate(date: unknown): date is ISODate {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(date + 'T00:00:00Z');
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === date;
}

/** 0 = Montag … 6 = Sonntag */
export const weekday = (date: ISODate): number => (((dayNumber(date) + 3) % 7) + 7) % 7;

export function isoWeek(date: ISODate): { year: number; week: number } {
  const n = dayNumber(date);
  const thursday = n - weekday(date) + 3;
  const year = Number(fromDayNumber(thursday).slice(0, 4));
  const firstDay = dayNumber(`${pad(year, 4)}-01-01`);
  return { year, week: Math.floor((thursday - firstDay) / 7) + 1 };
}

export const monthStart = (date: ISODate): ISODate => date.slice(0, 7) + '-01';
export const yearStart = (date: ISODate): ISODate => date.slice(0, 4) + '-01-01';
export const weekStart = (date: ISODate): ISODate => addDays(date, -weekday(date));

export function addMonths(date: ISODate, n: number): ISODate {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}-01`;
}

export const monthEnd = (date: ISODate): ISODate => addDays(addMonths(date, 1), -1);
export const yearEnd = (date: ISODate): ISODate => date.slice(0, 4) + '-12-31';

export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let n = dayNumber(from), e = dayNumber(to); n <= e; n++) out.push(fromDayNumber(n));
  return out;
}

export const floorMinute = (ms: number): number => Math.floor(ms / MINUTE);

/** Minuten zwischen zwei Zeitpunkten, gemessen an der angezeigten Uhrzeit (ohne Sekunden) */
export const minutesBetween = (a: number, b: number): number => floorMinute(b) - floorMinute(a);
