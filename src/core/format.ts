import { isoWeek, weekday, type ISODate } from './time';
import type { DayResult, Status } from './calc';
import type { Half, Kind } from './types';

export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const two = (n: number) => String(n).padStart(2, '0');

/** 450 → '7:30', -90 → '−1:30' */
export function hm(min: number, sign = false): string {
  const a = Math.abs(Math.round(min));
  const prefix = min < 0 ? '−' : sign && min > 0 ? '+' : '';
  return `${prefix}${Math.floor(a / 60)}:${two(a % 60)}`;
}

/** 450 → '7,50' */
export function dec(min: number, minus = '−'): string {
  const s = (Math.abs(min) / 60).toFixed(2).replace('.', ',');
  return min < 0 && s !== '0,00' ? minus + s : s;
}

export function hms(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** 'TT.MM.JJJJ' */
export const deDate = (d: ISODate): string => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
export const deDateShort = (d: ISODate): string => `${d.slice(8)}.${d.slice(5, 7)}.`;
export const longDate = (d: ISODate): string => `${WEEKDAYS[weekday(d)]}, ${deDate(d)}`;
export const monthName = (d: ISODate): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export const kw = (d: ISODate): string => `KW ${isoWeek(d).week}`;
/** 5.5 → '5,5' */
export const num = (n: number): string => String(n).replace('.', ',');
export const dayCount = (n: number): string => `${num(n)} ${n === 1 ? 'Tag' : 'Tage'}`;

/** Versteht '7:30', '7,5', '7.5' und '7'. Liefert Minuten oder null. */
export function parseDuration(text: string): number | null {
  const t = text.trim().replace('−', '-');
  let m = /^(-?)(\d{1,4}):([0-5]\d)$/.exec(t);
  if (m) return (m[1] ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  m = /^(-?)(\d{1,4})(?:[,.](\d{1,3}))?$/.exec(t);
  if (m) return (m[1] ? -1 : 1) * Math.round(Number(`${m[2]}.${m[3] ?? 0}`) * 60);
  return null;
}

export const KIND_LABEL: Record<Kind, string> = {
  krank: 'Krankheitstag',
  schlechtwetter: 'Schlechtwetter',
  urlaub: 'Urlaub',
  feiertag: 'Feiertag',
};

/** 'Urlaub', '½ Feiertag' oder '½ Feiertag + ½ Urlaub' */
export const kindLabel = (kind: Kind, half: Half | null | undefined): string =>
  half ? `½ ${KIND_LABEL[kind]}${half === 'urlaub' ? ' + ½ Urlaub' : ''}` : KIND_LABEL[kind];

const STATUS_LABEL: Record<Status, string> = {
  ...KIND_LABEL,
  work: 'Arbeit',
  ausgleich: 'Freizeitausgleich',
  frei: 'Frei',
  fehlt: 'Eintrag fehlt',
  offen: '',
};

export function statusLabel(d: DayResult): string {
  const extra = d.weather > 0 ? ' + Schlechtwetter' : d.timeOff > 0 ? ' + Freizeitausgleich' : '';
  if (d.status === 'work') {
    const base = d.running && !d.entries.length ? 'Läuft' : 'Arbeit';
    if (d.kind) return `${base} + ${kindLabel(d.kind, d.half)}${d.half ? extra : ''}`;
    return base + extra;
  }
  if (d.kind && d.half) return kindLabel(d.kind, d.half) + extra;
  return STATUS_LABEL[d.status];
}

/** Arbeitsorte vergleichen, ohne Groß-/Kleinschreibung und doppelte Leerzeichen */
export const cleanName = (s: string): string => s.trim().replace(/\s+/g, ' ');
export const nameKey = (s: string): string => cleanName(s).toLocaleLowerCase('de');
