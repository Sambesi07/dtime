import { targetFor, type Season } from './schedule';
import { addDays, dateOf, eachDay, floorMinute, MINUTE, minutesBetween, weekday, type ISODate } from './time';
import { dayId, type Adjustment, type AppData, type Break, type DayRecord, type Entry, type Kind, type Profile, type Running } from './types';

/* ---------- Pausen und laufende Erfassung ---------- */

/** Erfasste Pausen in Minuten. Eine offene Pause endet spätestens bei `until`. */
export function breakMinutes(breaks: Break[], until: number): number {
  let sum = 0;
  for (const b of breaks) {
    const end = Math.min(b.end ?? until, until);
    if (end > b.start) sum += minutesBetween(b.start, end);
  }
  return sum;
}

export const isPaused = (r: Running): boolean => r.breaks.at(-1)?.end === null;

/** Laufende Arbeitszeit in Millisekunden, immer aus Zeitstempeln berechnet */
export function elapsedMs(r: Running, now: number): number {
  const until = r.stoppedAt ?? now;
  let ms = until - r.start;
  for (const b of r.breaks) {
    const end = Math.min(b.end ?? until, until);
    if (end > b.start) ms -= end - b.start;
  }
  return Math.max(0, ms);
}

/**
 * Vorschlag für die Tagespause. Erfasste und schon gebuchte Pausen haben Vorrang,
 * die Standardpause gilt nur, wenn noch gar keine Pause bekannt ist.
 */
export function suggestPause(o: { recorded: number; booked: number; standard: number }): number {
  const known = o.recorded + o.booked;
  return known > 0 ? known : o.standard;
}

/** Ende = Startzeit + Tagessoll + Pause, bereits geleistete Blöcke werden berücksichtigt */
export function expectedEnd(o: {
  start: number;
  soll: number;
  standardPause: number;
  recorded: number;
  bookedPause: number;
  bookedGross: number;
}): { at: number; pause: number } {
  const pause = Math.max(o.standardPause, o.recorded + o.bookedPause);
  const need = Math.max(0, o.soll + pause - o.bookedGross);
  return { at: o.start + need * MINUTE, pause };
}

export const FORGOTTEN_MS = 14 * 3_600_000;

/* ---------- Prüfungen ---------- */

export type RangeProblem = 'reversed' | 'too-long' | 'future' | null;

export function checkRange(start: number, end: number, now: number): RangeProblem {
  if (end <= start) return 'reversed';
  if (end - start > 25 * 3_600_000) return 'too-long';
  if (floorMinute(end) > floorMinute(now)) return 'future';
  return null;
}

export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }): boolean =>
  floorMinute(a.start) < floorMinute(b.end) && floorMinute(b.start) < floorMinute(a.end);

/* ---------- Tagesberechnung ---------- */

export interface DayInput {
  date: ISODate;
  soll: number;
  season: Season;
  entries: Pick<Entry, 'start' | 'end' | 'pauseMin'>[];
  record?: Pick<DayRecord, 'kind' | 'weather' | 'weatherMin'> | undefined;
  /** als Freizeit genommene Überstunden an diesem Tag */
  timeOff?: number;
  /** Tag läuft noch oder liegt in der Zukunft: erzeugt keine Minusstunden */
  open: boolean;
}

export interface DayFigures {
  gross: number;
  pause: number;
  net: number;
  /** angerechnete Zeit durch Abwesenheit, Schlechtwetter und Freizeitausgleich */
  credit: number;
  /** davon Schlechtwetter */
  weather: number;
  overtime: number;
  /** Soll, das in die Überstunden eingeht. 0 bei Tagen ohne Eintrag. */
  sollCounted: number;
}

export function computeDay(d: DayInput): DayFigures {
  const gross = d.entries.reduce((s, e) => s + Math.max(0, minutesBetween(e.start, e.end)), 0);
  const pause = d.entries.reduce((s, e) => s + Math.max(0, e.pauseMin), 0);
  const net = Math.max(0, gross - pause);
  const rest = Math.max(0, d.soll - net);
  const kind = d.record?.kind ?? null;

  let credit = 0;
  let weather = 0;
  let known = d.entries.length > 0;
  if (kind === 'feiertag') {
    credit = d.soll;
    known = true;
  } else if (kind) {
    credit = rest;
    if (kind === 'schlechtwetter') weather = rest;
    known = true;
  } else {
    if (d.record?.weather === 'rest') weather = rest;
    if (d.record?.weather === 'fixed') weather = Math.min(rest, Math.max(0, d.record.weatherMin));
    if (weather > 0) known = true;
    const off = Math.min(rest - weather, Math.max(0, d.timeOff ?? 0));
    if (off > 0 && off >= rest - weather) known = true;
    credit = weather + off;
  }

  if (!known) return { gross, pause, net, credit: 0, weather: 0, overtime: 0, sollCounted: 0 };
  const raw = net + credit - d.soll;
  const overtime = d.open ? Math.max(0, raw) : raw;
  return { gross, pause, net, credit, weather, overtime, sollCounted: net + credit - overtime };
}

/* ---------- Auswertung ---------- */

export type Status =
  | 'work'
  | 'krank'
  | 'schlechtwetter'
  | 'urlaub'
  | 'feiertag'
  | 'ausgleich'
  | 'frei'
  | 'fehlt'
  | 'offen';

export interface DayResult extends DayFigures {
  date: ISODate;
  soll: number;
  season: Season;
  status: Status;
  kind: Kind | null;
  running: boolean;
  entries: Entry[];
  record: DayRecord | undefined;
  timeOff: number;
  edited: boolean;
  locations: string[];
}

export interface Totals {
  net: number;
  overtime: number;
  credit: number;
  weather: number;
  soll: number;
  pause: number;
  krank: number;
  urlaub: number;
  feiertag: number;
  workDays: number;
  missing: number;
}

export interface Evaluation {
  profile: Profile;
  today: ISODate;
  trackFrom: ISODate;
  day(date: ISODate): DayResult;
  range(from: ISODate, to: ISODate): DayResult[];
  balanceAt(date: ISODate): number;
  target(date: ISODate): { soll: number; season: Season };
  adjustments: Adjustment[];
}

export function evaluate(data: AppData, profileId: string, today: ISODate): Evaluation {
  const profile = data.profiles.find((p) => p.id === profileId) ?? data.profiles[0]!;
  const id = profile.id;
  const schedules = data.schedules.filter((s) => s.profileId === id);
  const adjustments = data.adjustments
    .filter((a) => a.profileId === id)
    .sort((a, b) => (a.date === b.date ? a.updatedAt - b.updatedAt : a.date < b.date ? -1 : 1));
  const records = new Map(data.days.filter((d) => d.profileId === id).map((d) => [d.id, d]));
  const entries = new Map<ISODate, Entry[]>();
  let trackFrom = dateOf(profile.createdAt);
  for (const e of data.entries) {
    if (e.profileId !== id) continue;
    const list = entries.get(e.date);
    if (list) list.push(e);
    else entries.set(e.date, [e]);
    if (e.date < trackFrom) trackFrom = e.date;
  }
  for (const list of entries.values()) list.sort((a, b) => a.start - b.start);
  for (const r of records.values()) if (r.kind && r.date < trackFrom) trackFrom = r.date;
  const timeOff = new Map<ISODate, number>();
  for (const a of adjustments) {
    if (a.type === 'freizeit') timeOff.set(a.date, (timeOff.get(a.date) ?? 0) + a.minutes);
  }
  const running = data.running?.profileId === id ? data.running : null;
  const runningDate = running ? dateOf(running.start) : null;

  const cache = new Map<ISODate, DayResult>();
  const day = (date: ISODate): DayResult => {
    const hit = cache.get(date);
    if (hit) return hit;
    const { soll, season } = targetFor(date, schedules);
    const list = entries.get(date) ?? [];
    const record = records.get(dayId(id, date));
    const off = timeOff.get(date) ?? 0;
    const isRunning = runningDate === date;
    const figures = computeDay({ date, soll, season, entries: list, record, timeOff: off, open: isRunning || date >= today });
    const kind = record?.kind ?? null;
    let status: Status;
    if (list.length || isRunning) status = 'work';
    else if (kind) status = kind;
    else if (figures.weather > 0) status = 'schlechtwetter';
    else if (soll > 0 && off >= soll) status = 'ausgleich';
    else if (soll === 0) status = 'frei';
    else if (date < today && date >= trackFrom) status = 'fehlt';
    else status = 'offen';
    const result: DayResult = {
      ...figures,
      date,
      soll,
      season,
      status,
      kind,
      running: isRunning,
      entries: list,
      record,
      timeOff: off,
      edited: (record?.history.length ?? 0) > 0,
      locations: [...new Set([...list.map((e) => e.location), isRunning ? running!.location : ''].filter(Boolean))],
    };
    cache.set(date, result);
    return result;
  };

  const ledger = new Map<ISODate, number>();
  const balanceAt = (date: ISODate): number => {
    const hit = ledger.get(date);
    if (hit !== undefined) return hit;
    let sum = profile.startBalanceMin;
    for (let d = trackFrom; d <= date; d = addDays(d, 1)) sum += day(d).overtime;
    for (const a of adjustments) if (a.date <= date) sum += a.type === 'ergaenzt' ? a.minutes : -a.minutes;
    ledger.set(date, sum);
    return sum;
  };

  return {
    profile,
    today,
    trackFrom,
    adjustments,
    day,
    range: (from, to) => eachDay(from, to).map(day),
    balanceAt,
    target: (date) => targetFor(date, schedules),
  };
}

export function totals(days: DayResult[]): Totals {
  const t: Totals = { net: 0, overtime: 0, credit: 0, weather: 0, soll: 0, pause: 0, krank: 0, urlaub: 0, feiertag: 0, workDays: 0, missing: 0 };
  for (const d of days) {
    t.net += d.net;
    t.overtime += d.overtime;
    t.credit += d.credit;
    t.weather += d.weather;
    t.soll += d.sollCounted;
    t.pause += d.pause;
    if (d.soll > 0 && d.kind === 'krank') t.krank++;
    if (d.soll > 0 && d.kind === 'urlaub') t.urlaub++;
    if (d.kind === 'feiertag') t.feiertag++;
    if (d.entries.length) t.workDays++;
    if (d.status === 'fehlt') t.missing++;
  }
  return t;
}

export const isWeekend = (date: ISODate): boolean => weekday(date) >= 5;

/* ---------- Mehrtägige Abwesenheit ---------- */

export interface AbsenceStep {
  date: ISODate;
  /** set = wird eingetragen, conflict = es gibt schon etwas, holiday = Feiertag bleibt, free = ohne Sollstunden */
  action: 'set' | 'conflict' | 'holiday' | 'free';
  /** Beschreibung des vorhandenen Eintrags */
  existing?: string;
}

/** Zählt nur Tage mit Sollstunden. Eingetragene Feiertage verbrauchen keinen Urlaubstag. */
export function planAbsence(
  ev: Pick<Evaluation, 'day'>,
  start: ISODate,
  count: number,
  kind: Kind,
  describe: (d: DayResult) => string,
): AbsenceStep[] {
  const steps: AbsenceStep[] = [];
  let left = count;
  for (let i = 0; left > 0 && i < 1500; i++) {
    const date = addDays(start, i);
    const d = ev.day(date);
    if (d.soll === 0) {
      // Einzelner Feiertag am freien Wochenende darf bewusst eingetragen werden
      if (kind === 'feiertag' && count === 1) {
        steps.push(d.entries.length || d.kind ? { date, action: 'conflict', existing: describe(d) } : { date, action: 'set' });
        break;
      }
      steps.push({ date, action: 'free' });
      continue;
    }
    if (kind === 'urlaub' && d.kind === 'feiertag') {
      steps.push({ date, action: 'holiday' });
      continue;
    }
    left--;
    const taken = d.entries.length > 0 || d.running || d.kind !== null || d.weather > 0 || d.timeOff > 0;
    steps.push(taken ? { date, action: 'conflict', existing: describe(d) } : { date, action: 'set' });
  }
  return steps;
}
