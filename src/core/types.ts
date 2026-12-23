import type { ISODate } from './time';

/** Ganztägige Tagesarten, die im Tag gespeichert werden */
export type Kind = 'krank' | 'schlechtwetter' | 'urlaub' | 'feiertag';

/**
 * Halbe Tage gibt es bei Urlaub und Feiertag. Der Wert sagt, was in der anderen Hälfte ist.
 * Halber Feiertag mit halbem Urlaub wird immer als Feiertag mit `half: 'urlaub'` gespeichert.
 */
export type Half = 'arbeit' | 'urlaub';
export const cleanHalf = (kind: string | null, half: Half | null | undefined): Half | null =>
  !half || (kind !== 'urlaub' && kind !== 'feiertag') ? null : kind === 'urlaub' ? 'arbeit' : half;

export interface Break {
  start: number;
  end: number | null;
}

/** Laufende oder gestoppte, noch nicht bestätigte Erfassung. Es gibt höchstens eine. */
export interface Running {
  id: 'current';
  profileId: string;
  start: number;
  breaks: Break[];
  /** gesetzt, sobald „Stopp“ gedrückt wurde */
  stoppedAt: number | null;
  location: string;
  /** von Hand korrigierte Zeiten */
  edits: Change[];
}

/** Ein Arbeitsblock. `date` ist der Tag, an dem er begonnen hat. */
export interface Entry {
  id: string;
  profileId: string;
  date: ISODate;
  start: number;
  end: number;
  breaks: Break[];
  pauseMin: number;
  location: string;
  createdAt: number;
  updatedAt: number;
}

export interface Change {
  at: number;
  field: string;
  old: string;
  new: string;
}

/** Zusätze zu einem Tag: Tagesart, Schlechtwetter, Notiz, Änderungsverlauf */
export interface DayRecord {
  id: string;
  profileId: string;
  date: ISODate;
  kind: Kind | null;
  /** fehlt bei ganzen Tagen und in älteren Daten */
  half?: Half | null;
  weather: 'none' | 'rest' | 'fixed';
  weatherMin: number;
  note: string;
  tags: string[];
  history: Change[];
  updatedAt: number;
}

/** Zeitraum, der sich jedes Jahr wiederholt. Beginn und Ende sind je eine KW oder ein Datum. */
export interface WeekRange {
  from: number;
  to: number;
  /** 'MM-TT'. Wenn gesetzt, gilt dieser Tag statt der KW. */
  fromDay?: string | undefined;
  toDay?: string | undefined;
}

export interface Schedule {
  id: string;
  profileId: string;
  validFrom: ISODate;
  /** Sollminuten Montag bis Sonntag */
  summer: number[];
  winter: number[];
  summerWeeks: WeekRange;
  winterWeeks: WeekRange;
  updatedAt: number;
}

export interface Profile {
  id: string;
  name: string;
  defaultPauseMin: number;
  vacationDays: number;
  startBalanceMin: number;
  createdAt: number;
  updatedAt: number;
}

export type AdjustmentType = 'ergaenzt' | 'ausbezahlt' | 'freizeit';

/** Manuelle Buchung auf dem Überstundenkonto. `minutes` ist immer positiv. */
export interface Adjustment {
  id: string;
  profileId: string;
  date: ISODate;
  type: AdjustmentType;
  minutes: number;
  note: string;
  updatedAt: number;
}

export interface Place {
  id: string;
  name: string;
  lastUsed: number;
}

export interface Meta {
  id: 'meta';
  personName: string;
  activeProfileId: string;
  currentLocation: string;
  firstUse: number;
  lastBackupAt: number | null;
  backupSnoozedUntil: number;
  installHintSeen: boolean;
}

export interface AppData {
  meta: Meta;
  running: Running | null;
  profiles: Profile[];
  schedules: Schedule[];
  entries: Entry[];
  days: DayRecord[];
  adjustments: Adjustment[];
  places: Place[];
}

export const DEFAULT_PROFILE = 'default';
export const dayId = (profileId: string, date: ISODate) => `${profileId}|${date}`;

export const emptyDay = (profileId: string, date: ISODate): DayRecord => ({
  id: dayId(profileId, date),
  profileId,
  date,
  kind: null,
  weather: 'none',
  weatherMin: 0,
  note: '',
  tags: [],
  history: [],
  updatedAt: 0,
});

export const defaultSchedule = (profileId: string): Schedule => ({
  id: `${profileId}-start`,
  profileId,
  validFrom: '1970-01-01',
  summer: [450, 450, 450, 450, 450, 0, 0],
  winter: [450, 450, 450, 450, 450, 0, 0],
  summerWeeks: { from: 17, to: 48 },
  winterWeeks: { from: 49, to: 16 },
  updatedAt: 0,
});

export const defaultProfile = (id: string, name: string, now: number): Profile => ({
  id,
  name,
  defaultPauseMin: 30,
  vacationDays: 30,
  startBalanceMin: 0,
  createdAt: now,
  updatedAt: 0,
});

export const defaultMeta = (now: number): Meta => ({
  id: 'meta',
  personName: '',
  activeProfileId: DEFAULT_PROFILE,
  currentLocation: '',
  firstUse: now,
  lastBackupAt: null,
  backupSnoozedUntil: 0,
  installHintSeen: false,
});

export const freshData = (now: number): AppData => ({
  meta: defaultMeta(now),
  running: null,
  profiles: [defaultProfile(DEFAULT_PROFILE, 'Hauptjob', now)],
  schedules: [defaultSchedule(DEFAULT_PROFILE)],
  entries: [],
  days: [],
  adjustments: [],
  places: [],
});

/** Fehler, dessen Text direkt angezeigt werden darf */
export class UserError extends Error {}
