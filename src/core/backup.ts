/** Sicherung als JSON: schreiben, streng prüfen, ersetzen oder zusammenführen */
import { overlaps } from './calc';
import { nameKey } from './format';
import { addDays, dateOf, DAY, isValidDate, toUtc } from './time';
import {
  cleanHalf,
  dayId,
  defaultMeta,
  defaultSchedule,
  UserError,
  type Adjustment,
  type AppData,
  type Break,
  type Change,
  type DayRecord,
  type Entry,
  type Place,
  type Profile,
  type Running,
  type Schedule,
  type WeekRange,
} from './types';

/** 2: halbe Tage. Ältere Apps würden daraus ganze machen und lehnen die Datei deshalb ab. */
export const BACKUP_FORMAT = 2;

export function toBackup(data: AppData, now: number): string {
  return JSON.stringify({ app: 'DTime', format: BACKUP_FORMAT, exportedAt: new Date(now).toISOString(), data }, null, 1);
}

export const BACKUP_EVERY = 7 * DAY;

/** Erinnern, wenn es noch keine Sicherung gibt oder die letzte älter als 7 Tage ist. Ohne Einträge gibt es nichts zu sichern. */
export const backupDue = (data: AppData, now: number): boolean => {
  const { lastBackupAt, backupSnoozedUntil } = data.meta;
  if (!data.entries.length && !data.days.length) return false;
  return now >= backupSnoozedUntil && (lastBackupAt === null || now - lastBackupAt > BACKUP_EVERY);
};

/** „Später“ gilt bis zum Beginn des nächsten Tages */
export const snoozeUntil = (now: number): number => toUtc(addDays(dateOf(now), 1), '00:00');

export interface Backup {
  exportedAt: number;
  data: AppData;
}

class Bad extends Error {}
type Obj = Record<string, unknown>;

const obj = (v: unknown, at: string): Obj => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Bad(at);
  return v as Obj;
};
const str = (v: unknown, at: string, max = 5000): string => {
  if (typeof v !== 'string' || v.length > max) throw new Bad(at);
  return v;
};
const id = (v: unknown, at: string): string => {
  const s = str(v, at, 200);
  if (!s) throw new Bad(at);
  return s;
};
const num = (v: unknown, at: string, min = 0, max = 1e14): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Bad(at);
  return v;
};
const date = (v: unknown, at: string): string => {
  if (!isValidDate(v)) throw new Bad(at);
  return v;
};
const oneOf = <T>(v: unknown, list: readonly T[], at: string): T => {
  if (!list.includes(v as T)) throw new Bad(at);
  return v as T;
};
const list = <T>(v: unknown, at: string, fn: (o: Obj, at: string) => T): T[] => {
  if (!Array.isArray(v)) throw new Bad(at);
  return v.map((x, i) => fn(obj(x, `${at} ${i + 1}`), `${at} ${i + 1}`));
};
const breaks = (v: unknown, at: string): Break[] =>
  list(v, at, (o, a) => ({ start: num(o.start, a), end: o.end === null ? null : num(o.end, a) }));
const changes = (v: unknown, at: string): Change[] =>
  list(v, at, (o, a) => ({ at: num(o.at, a), field: str(o.field, a), old: str(o.old, a), new: str(o.new, a) }));

function unique<T extends { id: string }>(items: T[], at: string): T[] {
  if (new Set(items.map((x) => x.id)).size !== items.length) throw new Bad(at);
  return items;
}

/** Prüft eine Sicherungsdatei vollständig. Unbekannte Felder werden verworfen. */
export function parseBackup(text: string): Backup {
  let root: Obj;
  try {
    root = obj(JSON.parse(text.replace(/^\uFEFF/, '')), 'Datei');
  } catch {
    throw new UserError('Die Datei ist beschädigt oder keine DTime-Sicherung.');
  }
  if (root.app !== 'DTime') throw new UserError('Das ist keine DTime-Sicherung.');
  if (typeof root.format !== 'number' || root.format < 1) throw new UserError('Die Sicherung hat kein gültiges Format.');
  if (root.format > BACKUP_FORMAT) throw new UserError('Die Sicherung stammt aus einer neueren DTime-Version. Aktualisiere zuerst die App.');
  try {
    const d = obj(root.data, 'Daten');
    const profiles = unique(
      list(d.profiles, 'Profil', (o, a): Profile => ({
        id: id(o.id, a),
        name: str(o.name, a, 200),
        defaultPauseMin: num(o.defaultPauseMin, a, 0, 1440),
        vacationDays: num(o.vacationDays, a, 0, 366),
        startBalanceMin: num(o.startBalanceMin, a, -1e7, 1e7),
        createdAt: num(o.createdAt, a),
        updatedAt: num(o.updatedAt, a),
      })),
      'Profile',
    );
    if (!profiles.length) throw new Bad('Profile');
    const known = new Set(profiles.map((p) => p.id));
    const profile = (v: unknown, a: string): string => {
      if (!known.has(v as string)) throw new Bad(a);
      return v as string;
    };
    const minutes7 = (v: unknown, a: string): number[] => {
      if (!Array.isArray(v) || v.length !== 7) throw new Bad(a);
      return v.map((x) => num(x, a, 0, 1440));
    };
    const weeks = (v: unknown, a: string): WeekRange => {
      const o = obj(v, a);
      const day = (x: unknown) => (x === undefined || x === null ? undefined : date(`2025-${str(x, a, 5)}`, a).slice(5));
      const [fromDay, toDay] = [day(o.fromDay), day(o.toDay)];
      return { from: num(o.from, a, 1, 53), to: num(o.to, a, 1, 53), ...(fromDay ? { fromDay } : {}), ...(toDay ? { toDay } : {}) };
    };
    const schedules = unique(
      list(d.schedules, 'Sollstunden', (o, a): Schedule => ({
        id: id(o.id, a),
        profileId: profile(o.profileId, a),
        validFrom: date(o.validFrom, a),
        summer: minutes7(o.summer, a),
        winter: minutes7(o.winter, a),
        summerWeeks: weeks(o.summerWeeks, a),
        winterWeeks: weeks(o.winterWeeks, a),
        updatedAt: num(o.updatedAt, a),
      })),
      'Sollstunden',
    );
    for (const p of profiles) if (!schedules.some((s) => s.profileId === p.id)) schedules.push(defaultSchedule(p.id));
    const entries = unique(
      list(d.entries, 'Zeiteintrag', (o, a): Entry => {
        const e: Entry = {
          id: id(o.id, a),
          profileId: profile(o.profileId, a),
          date: date(o.date, a),
          start: num(o.start, a),
          end: num(o.end, a),
          breaks: breaks(o.breaks, a),
          pauseMin: num(o.pauseMin, a, 0, 1500),
          location: str(o.location, a),
          createdAt: num(o.createdAt, a),
          updatedAt: num(o.updatedAt, a),
        };
        if (e.end <= e.start) throw new Bad(a);
        return e;
      }),
      'Zeiteinträge',
    );
    const days = unique(
      list(d.days, 'Tag', (o, a): DayRecord => {
        const profileId = profile(o.profileId, a);
        const day = date(o.date, a);
        if (!Array.isArray(o.tags)) throw new Bad(a);
        const kind = oneOf(o.kind, [null, 'krank', 'schlechtwetter', 'urlaub', 'feiertag'] as const, a);
        return {
          id: dayId(profileId, day),
          profileId,
          date: day,
          kind,
          half: cleanHalf(kind, oneOf(o.half ?? null, [null, 'arbeit', 'urlaub'] as const, a)),
          weather: oneOf(o.weather, ['none', 'rest', 'fixed'] as const, a),
          weatherMin: num(o.weatherMin, a, 0, 1440),
          note: str(o.note, a),
          tags: o.tags.map((t) => str(t, a, 200)),
          history: changes(o.history, a),
          updatedAt: num(o.updatedAt, a),
        };
      }),
      'Tage',
    );
    const adjustments = unique(
      list(d.adjustments, 'Überstundenbuchung', (o, a): Adjustment => ({
        id: id(o.id, a),
        profileId: profile(o.profileId, a),
        date: date(o.date, a),
        type: oneOf(o.type, ['ergaenzt', 'ausbezahlt', 'freizeit'] as const, a),
        minutes: num(o.minutes, a, 0, 1e7),
        note: str(o.note, a),
        updatedAt: num(o.updatedAt, a),
      })),
      'Überstundenbuchungen',
    );
    const places = unique(
      list(d.places, 'Arbeitsort', (o, a): Place => ({ id: id(o.id, a), name: str(o.name, a, 500), lastUsed: num(o.lastUsed, a) })),
      'Arbeitsorte',
    );
    let running: Running | null = null;
    if (d.running !== null && d.running !== undefined) {
      const o = obj(d.running, 'Laufende Erfassung');
      const a = 'Laufende Erfassung';
      running = {
        id: 'current',
        profileId: profile(o.profileId, a),
        start: num(o.start, a),
        breaks: breaks(o.breaks, a),
        stoppedAt: o.stoppedAt === null ? null : num(o.stoppedAt, a),
        location: str(o.location, a),
        edits: changes(o.edits, a),
      };
    }
    const m = obj(d.meta, 'Einstellungen');
    const at = 'Einstellungen';
    const exportedAt = Date.parse(str(root.exportedAt, at));
    if (Number.isNaN(exportedAt)) throw new Bad(at);
    return {
      exportedAt,
      data: {
        meta: {
          ...defaultMeta(num(m.firstUse, at)),
          personName: str(m.personName, at),
          activeProfileId: known.has(m.activeProfileId as string) ? (m.activeProfileId as string) : profiles[0]!.id,
          currentLocation: str(m.currentLocation, at),
          lastBackupAt: exportedAt,
          installHintSeen: true,
        },
        running,
        profiles,
        schedules,
        entries,
        days,
        adjustments,
        places,
      },
    };
  } catch (e) {
    if (e instanceof Bad) throw new UserError(`Die Sicherung ist beschädigt (${e.message}). Es wurde nichts verändert.`);
    throw e;
  }
}

export interface MergeResult {
  data: AppData;
  added: number;
  updated: number;
  overlapping: number;
}

/** Zusammenführen: je Datensatz gewinnt die neuere Fassung, nichts wird gelöscht. */
export function mergeBackup(current: AppData, incoming: AppData): MergeResult {
  let added = 0;
  let updated = 0;
  const merge = <T extends { id: string; updatedAt: number }>(a: T[], b: T[], count = false): T[] => {
    const map = new Map(a.map((x) => [x.id, x]));
    for (const x of b) {
      const old = map.get(x.id);
      if (!old) {
        map.set(x.id, x);
        if (count) added++;
      } else if (x.updatedAt > old.updatedAt) {
        map.set(x.id, x);
        if (count) updated++;
      }
    }
    return [...map.values()];
  };

  const same = new Set(current.entries.map((e) => `${e.profileId}|${e.start}|${e.end}`));
  const ids = new Set(current.entries.map((e) => e.id));
  const entries = merge(
    current.entries,
    incoming.entries.filter((e) => ids.has(e.id) || !same.has(`${e.profileId}|${e.start}|${e.end}`)),
    true,
  );
  const profiles = merge(current.profiles, incoming.profiles).map((p) => {
    const other = [...current.profiles, ...incoming.profiles].filter((x) => x.id === p.id).map((x) => x.createdAt);
    return { ...p, createdAt: Math.min(p.createdAt, ...other) };
  });
  const byStart = new Map<string, Schedule>();
  for (const s of merge(current.schedules, incoming.schedules)) {
    const key = `${s.profileId}|${s.validFrom}`;
    const old = byStart.get(key);
    if (!old || s.updatedAt > old.updatedAt) byStart.set(key, s);
  }
  const places = [...current.places];
  const names = new Set(places.map((p) => nameKey(p.name)));
  for (const p of incoming.places) {
    if (names.has(nameKey(p.name))) continue;
    names.add(nameKey(p.name));
    places.push(places.some((x) => x.id === p.id) ? { ...p, id: `${p.id}-2` } : p);
  }

  const sorted = [...entries].sort((a, b) => (a.profileId === b.profileId ? a.start - b.start : a.profileId < b.profileId ? -1 : 1));
  let overlapping = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.profileId === sorted[i - 1]!.profileId && overlaps(sorted[i]!, sorted[i - 1]!)) overlapping++;
  }

  return {
    data: {
      meta: {
        ...current.meta,
        personName: current.meta.personName || incoming.meta.personName,
        firstUse: Math.min(current.meta.firstUse, incoming.meta.firstUse),
      },
      running: current.running,
      profiles,
      schedules: [...byStart.values()],
      entries,
      days: merge(current.days, incoming.days, true),
      adjustments: merge(current.adjustments, incoming.adjustments, true),
      places,
    },
    added,
    updated,
    overlapping,
  };
}
