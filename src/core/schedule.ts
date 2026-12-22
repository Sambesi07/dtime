import { isoWeek, weekday, type ISODate } from './time';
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
  const season = seasonOfWeek(isoWeek(date).week, s);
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
