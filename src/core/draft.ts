/** Bearbeitung eines Tages: Eingaben prüfen, in Zeitstempel umrechnen und Änderungen protokollieren. */
import { checkRange, overlaps } from './calc';
import { hm, kindLabel, nameKey } from './format';
import { addDays, clock, dateOf, toUtc, type ISODate } from './time';
import type { Change, DayRecord, Entry, Half, Kind } from './types';

export type DraftKind = Kind | 'ausgleich' | null;

export interface BlockDraft {
  key: string;
  /** vorhandener Eintrag, null bei neuem Block */
  entry: Entry | null;
  from: string;
  to: string;
  nextDay: boolean;
  pauseMin: number;
  location: string;
}

export interface DayDraft {
  blocks: BlockDraft[];
  kind: DraftKind;
  half?: Half | null;
  weather: DayRecord['weather'];
  weatherMin: number;
  note: string;
  tags: string[];
}

export interface ResolvedBlock {
  entry: Entry | null;
  start: number;
  end: number;
  pauseMin: number;
  location: string;
}

export const toBlockDraft = (e: Entry): BlockDraft => ({
  key: e.id,
  entry: e,
  from: clock(e.start),
  to: clock(e.end),
  nextDay: dateOf(e.end) !== e.date,
  pauseMin: e.pauseMin,
  location: e.location,
});

/** Unveränderte Uhrzeiten behalten ihren genauen Zeitstempel. */
export function resolveBlock(date: ISODate, b: BlockDraft): ResolvedBlock {
  const e = b.entry;
  const start = e && clock(e.start) === b.from ? e.start : toUtc(date, b.from);
  const endDate = b.nextDay ? addDays(date, 1) : date;
  const end = e && clock(e.end) === b.to && dateOf(e.end) === endDate ? e.end : toUtc(endDate, b.to, start);
  return { entry: e, start, end, pauseMin: b.pauseMin, location: b.location };
}

export const PROBLEM_TEXT = {
  empty: 'Trage Beginn und Ende ein.',
  reversed: 'Das Ende liegt nicht nach dem Beginn.',
  'too-long': 'Ein Arbeitsblock darf höchstens 25 Stunden dauern.',
  future: 'Das Ende liegt in der Zukunft.',
  overlap: 'Dieser Block überschneidet sich mit einem anderen.',
} as const;
export type Problem = keyof typeof PROBLEM_TEXT;

/** Prüft alle Blöcke. `others` sind Einträge benachbarter Tage und die laufende Erfassung. */
export function checkBlocks(date: ISODate, blocks: BlockDraft[], others: { start: number; end: number }[], now: number): (Problem | null)[] {
  const resolved = blocks.map((b) => (b.from && b.to ? resolveBlock(date, b) : null));
  return resolved.map((r, i) => {
    if (!r) return 'empty';
    const p = checkRange(r.start, r.end, now);
    if (p) return p;
    const clash = others.some((o) => overlaps(r, o)) || resolved.some((x, j) => j !== i && x && x.end > x.start && overlaps(r, x));
    return clash ? 'overlap' : null;
  });
}

export const describeBlock = (b: { start: number; end: number; pauseMin: number }): string =>
  `${clock(b.start)}–${clock(b.end)}, Pause ${hm(b.pauseMin)}`;

const kindText = (k: DraftKind, half?: Half | null) => (k === null ? 'Arbeitstag' : k === 'ausgleich' ? 'Freizeitausgleich' : kindLabel(k, half));
const weatherText = (w: DayRecord['weather'], min: number) => (w === 'none' ? 'keins' : w === 'rest' ? 'Rest des Tages' : hm(min));

/** Alle zeitrelevanten Änderungen mit altem und neuem Wert */
export function diffDay(o: {
  at: number;
  past: boolean;
  before: { entries: Entry[]; kind: DraftKind; half?: Half | null; weather: DayRecord['weather']; weatherMin: number };
  after: { blocks: ResolvedBlock[]; kind: DraftKind; half?: Half | null; weather: DayRecord['weather']; weatherMin: number };
}): Change[] {
  const out: Change[] = [];
  const log = (field: string, a: string, b: string) => {
    if (a !== b) out.push({ at: o.at, field, old: a, new: b });
  };
  const kept = new Set(o.after.blocks.map((b) => b.entry?.id));
  for (const e of o.before.entries) if (!kept.has(e.id)) log('Zeiteintrag gelöscht', describeBlock(e), '–');
  for (const b of o.after.blocks) {
    const e = b.entry;
    if (!e) {
      log('Zeiteintrag nachgetragen', '–', describeBlock(b));
      continue;
    }
    log('Beginn', clock(e.start), clock(b.start));
    log('Ende', clock(e.end) + (dateOf(e.end) !== e.date ? ' (Folgetag)' : ''), clock(b.end) + (dateOf(b.end) !== e.date ? ' (Folgetag)' : ''));
    log('Pause', hm(e.pauseMin), hm(b.pauseMin));
    if (nameKey(e.location) !== nameKey(b.location)) log('Arbeitsort', e.location || '–', b.location || '–');
  }
  // Erstmaliges Eintragen für heute oder später ist keine nachträgliche Änderung
  if (o.past || o.before.kind !== null) log('Tagesart', kindText(o.before.kind, o.before.half), kindText(o.after.kind, o.after.half));
  if (o.past || o.before.weather !== 'none') {
    log('Schlechtwetter', weatherText(o.before.weather, o.before.weatherMin), weatherText(o.after.weather, o.after.weatherMin));
  }
  return out;
}

export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;#\n]/)) {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (t && !seen.has(nameKey(t))) {
      seen.add(nameKey(t));
      out.push(t);
    }
  }
  return out;
}
