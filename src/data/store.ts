/** Datenstand im Speicher und alle Aktionen. Der Stand ändert sich erst, wenn IndexedDB gespeichert hat. */
import { breakMinutes, checkRange, isPaused, overlaps, type AbsenceStep } from '../core/calc';
import { mergeBackup, type MergeResult } from '../core/backup';
import { diffDay, resolveBlock, checkBlocks, PROBLEM_TEXT, type DayDraft, type DraftKind } from '../core/draft';
import { cleanName, nameKey } from '../core/format';
import { targetFor } from '../core/schedule';
import { addDays, clock, dateOf, type ISODate } from '../core/time';
import {
  cleanHalf,
  dayId,
  defaultProfile,
  defaultSchedule,
  emptyDay,
  freshData,
  UserError,
  type Adjustment,
  type AppData,
  type DayRecord,
  type Entry,
  type Half,
  type Kind,
  type Meta,
  type Profile,
  type Running,
  type Schedule,
} from '../core/types';
import { load, replaceAll, write, type Tx } from './db';

let state: AppData | null = null;
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('dtime');

export const getState = (): AppData | null => state;
export const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export async function refresh(): Promise<void> {
  state = await load(Date.now());
  for (const fn of listeners) fn();
}
if (channel) channel.onmessage = () => void refresh().catch(() => {});

async function act<T>(fn: (tx: Tx, now: number) => Promise<T>): Promise<T> {
  const now = Date.now();
  const result = await write((tx) => fn(tx, now));
  await refresh();
  channel?.postMessage('changed');
  return result;
}

const newId = (): string =>
  crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const getMeta = async (tx: Tx): Promise<Meta> => (await tx.objectStore('meta').get('meta'))!;

async function getRunning(tx: Tx): Promise<Running> {
  const r = await tx.objectStore('running').get('current');
  if (!r) throw new UserError('Es läuft gerade keine Erfassung.');
  return r;
}

async function rememberPlace(tx: Tx, raw: string, now: number): Promise<string> {
  const name = cleanName(raw);
  if (!name) return '';
  const places = await tx.objectStore('places').getAll();
  const hit = places.find((p) => nameKey(p.name) === nameKey(name));
  await tx.objectStore('places').put(hit ? { ...hit, lastUsed: now } : { id: newId(), name, lastUsed: now });
  return hit?.name ?? name;
}

const getDay = async (tx: Tx, profileId: string, date: ISODate): Promise<DayRecord> =>
  (await tx.objectStore('days').get(dayId(profileId, date))) ?? emptyDay(profileId, date);

const clean = (r: Running, now: number): Running => ({ ...r, breaks: r.breaks.map((b) => ({ start: b.start, end: b.end ?? Math.max(now, b.start) })) });

/* ---------- Zeiterfassung ---------- */

export const startWork = () =>
  act(async (tx, now) => {
    if (await tx.objectStore('running').get('current')) throw new UserError('Die Erfassung läuft bereits.');
    const meta = await getMeta(tx);
    const entries = await tx.objectStore('entries').getAll();
    if (entries.some((e) => e.profileId === meta.activeProfileId && e.end > now)) {
      throw new UserError('Für diese Uhrzeit gibt es schon einen Eintrag. Prüfe die Uhr deines Geräts oder den Eintrag im Kalender.');
    }
    if (meta.currentLocation) await rememberPlace(tx, meta.currentLocation, now);
    await tx.objectStore('running').put({
      id: 'current',
      profileId: meta.activeProfileId,
      start: now,
      breaks: [],
      stoppedAt: null,
      location: meta.currentLocation,
      edits: [],
    });
  });

export const togglePause = () =>
  act(async (tx, now) => {
    const r = await getRunning(tx);
    if (r.stoppedAt !== null) throw new UserError('Die Erfassung ist gestoppt.');
    const breaks = isPaused(r)
      ? r.breaks.map((b, i) => (i === r.breaks.length - 1 ? { ...b, end: Math.max(now, b.start) } : b))
      : [...r.breaks, { start: Math.max(now, r.start), end: null }];
    await tx.objectStore('running').put({ ...r, breaks });
  });

export const stopWork = () =>
  act(async (tx, now) => {
    const r = await getRunning(tx);
    if (r.stoppedAt === null) await tx.objectStore('running').put({ ...r, stoppedAt: now });
  });

/** „Weiterarbeiten“: der versehentliche Stopp wird vollständig zurückgenommen */
export const continueWork = () =>
  act(async (tx) => {
    const r = await getRunning(tx);
    await tx.objectStore('running').put({ ...r, stoppedAt: null, edits: r.edits.filter((e) => e.field !== 'Ende') });
  });

/** Beginn oder Ende der offenen Erfassung von Hand korrigieren */
export const correctRunning = (times: { start: number; end: number }) =>
  act(async (tx, now) => {
    const r = await getRunning(tx);
    const problem = checkRange(times.start, times.end, now);
    if (problem) throw new UserError(PROBLEM_TEXT[problem]);
    const edits = [...r.edits];
    if (times.start !== r.start) edits.push({ at: now, field: 'Beginn', old: clock(r.start), new: clock(times.start) });
    if (r.stoppedAt === null || times.end !== r.stoppedAt) {
      edits.push({ at: now, field: 'Ende', old: r.stoppedAt === null ? 'nicht gestoppt' : clock(r.stoppedAt), new: clock(times.end) });
    }
    const breaks = r.breaks
      .map((b) => ({ start: Math.max(b.start, times.start), end: b.end }))
      .filter((b) => b.start < times.end && (b.end === null || b.end > b.start));
    await tx.objectStore('running').put({ ...r, start: times.start, stoppedAt: times.end, breaks, edits });
  });

export const discardRunning = () => act(async (tx) => void (await tx.objectStore('running').delete('current')));

/** `dayPause` ist die Pause des ganzen Tages, schon gebuchte Pausen werden abgezogen. */
export const saveStopped = (o: { dayPause: number; rest: boolean }) =>
  act(async (tx, now) => {
    const r = await getRunning(tx);
    if (r.stoppedAt === null) throw new UserError('Die Erfassung läuft noch.');
    const end = r.stoppedAt;
    const problem = checkRange(r.start, end, Math.max(now, end));
    if (problem) throw new UserError(PROBLEM_TEXT[problem]);
    const date = dateOf(r.start);
    const all = (await tx.objectStore('entries').getAll()).filter((e) => e.profileId === r.profileId);
    if (all.some((e) => overlaps(e, { start: r.start, end }))) throw new UserError(PROBLEM_TEXT.overlap);
    const booked = all.filter((e) => e.date === date).reduce((s, e) => s + e.pauseMin, 0);
    await tx.objectStore('entries').put({
      id: newId(),
      profileId: r.profileId,
      date,
      start: r.start,
      end,
      breaks: clean(r, end).breaks,
      pauseMin: Math.max(0, o.dayPause - booked),
      location: await rememberPlace(tx, r.location, now),
      createdAt: now,
      updatedAt: now,
    });
    const day = await getDay(tx, r.profileId, date);
    const weather = o.rest ? 'rest' : day.weather === 'rest' ? 'none' : day.weather;
    if (weather !== day.weather || r.edits.length) {
      await tx.objectStore('days').put({ ...day, weather, history: [...day.history, ...r.edits], updatedAt: now });
    }
    await tx.objectStore('running').delete('current');
  });

/** Arbeitsort für die laufende oder nächste Erfassung */
export const setLocation = (name: string) =>
  act(async (tx, now) => {
    const location = await rememberPlace(tx, name, now);
    await tx.objectStore('meta').put({ ...(await getMeta(tx)), currentLocation: location });
    const r = await tx.objectStore('running').get('current');
    if (r) await tx.objectStore('running').put({ ...r, location });
  });

/* ---------- Tage und Abwesenheit ---------- */

async function removeTimeOff(tx: Tx, profileId: string, date: ISODate): Promise<void> {
  for (const a of await tx.objectStore('adjustments').getAll()) {
    if (a.profileId === profileId && a.date === date && a.type === 'freizeit') await tx.objectStore('adjustments').delete(a.id);
  }
}

/** Arbeitszeiten bleiben immer erhalten, ersetzt wird nur die Tagesart. */
export const applyAbsence = (steps: AbsenceStep[], newKind: Kind, replace: boolean, newHalf: Half | null = null) =>
  act(async (tx, now) => {
    const { activeProfileId: profileId } = await getMeta(tx);
    const today = dateOf(now);
    let count = 0;
    for (const s of steps) {
      if (s.action !== 'set' && !(replace && s.action === 'conflict')) continue;
      const day = await getDay(tx, profileId, s.date);
      const kind = s.merge ? 'feiertag' : newKind;
      const half = s.merge ? 'urlaub' : cleanHalf(newKind, newHalf);
      const history = [...day.history];
      if ((day.kind && (day.kind !== kind || cleanHalf(day.kind, day.half) !== half)) || s.date < today) {
        history.push(
          ...diffDay({
            at: now,
            past: true,
            before: { entries: [], kind: day.kind, half: day.half, weather: 'none', weatherMin: 0 },
            after: { blocks: [], kind, half, weather: 'none', weatherMin: 0 },
          }),
        );
      }
      await removeTimeOff(tx, profileId, s.date);
      await tx.objectStore('days').put({ ...day, kind, half, weather: 'none', weatherMin: 0, history, updatedAt: now });
      count++;
    }
    return count;
  });

export const saveDay = (date: ISODate, draft: DayDraft) =>
  act(async (tx, now) => {
    const { activeProfileId: profileId } = await getMeta(tx);
    const all = (await tx.objectStore('entries').getAll()).filter((e) => e.profileId === profileId);
    const before = all.filter((e) => e.date === date).sort((a, b) => a.start - b.start);
    const others: { start: number; end: number }[] = all.filter((e) => e.date !== date);
    const running = await tx.objectStore('running').get('current');
    if (running?.profileId === profileId) others.push({ start: running.start, end: running.stoppedAt ?? now });
    const problem = checkBlocks(date, draft.blocks, others, now).find(Boolean);
    if (problem) throw new UserError(PROBLEM_TEXT[problem]);

    const blocks = draft.blocks.map((b) => resolveBlock(date, b));
    const day = await getDay(tx, profileId, date);
    const adjustments = (await tx.objectStore('adjustments').getAll()).filter(
      (a) => a.profileId === profileId && a.date === date && a.type === 'freizeit',
    );
    const schedules = (await tx.objectStore('schedules').getAll()).filter((s) => s.profileId === profileId);
    const { soll } = targetFor(date, schedules);
    const off = adjustments.reduce((s, a) => s + a.minutes, 0);
    const oldKind: DraftKind = day.kind ?? (!before.length && soll > 0 && off >= soll ? 'ausgleich' : null);

    const half = cleanHalf(draft.kind, draft.half);
    const canWeather = !draft.kind || half === 'arbeit';
    const weather = canWeather ? draft.weather : 'none';

    const changes = diffDay({
      at: now,
      past: date < dateOf(now),
      before: { entries: before, kind: oldKind, half: day.half, weather: day.weather, weatherMin: day.weatherMin },
      after: { blocks, kind: draft.kind, half, weather: draft.weather, weatherMin: draft.weatherMin },
    });

    const kept = new Set(blocks.map((b) => b.entry?.id));
    for (const e of before) if (!kept.has(e.id)) await tx.objectStore('entries').delete(e.id);
    for (const b of blocks) {
      const location = await rememberPlace(tx, b.location, now);
      const base: Entry = b.entry ?? { id: newId(), profileId, date, start: 0, end: 0, breaks: [], pauseMin: 0, location: '', createdAt: now, updatedAt: now };
      await tx.objectStore('entries').put({ ...base, start: b.start, end: b.end, pauseMin: b.pauseMin, location, updatedAt: now });
    }
    if (draft.kind === 'ausgleich') {
      if (oldKind !== 'ausgleich') {
        if (soll === 0) throw new UserError('Dieser Tag hat keine Sollstunden. Freizeitausgleich ist hier nicht nötig.');
        await removeTimeOff(tx, profileId, date);
        await tx.objectStore('adjustments').put({ id: newId(), profileId, date, type: 'freizeit', minutes: soll, note: '', updatedAt: now });
      }
    } else if (oldKind === 'ausgleich' || draft.kind) {
      await removeTimeOff(tx, profileId, date);
    }
    await tx.objectStore('days').put({
      ...day,
      kind: draft.kind === 'ausgleich' ? null : draft.kind,
      half,
      weather,
      weatherMin: weather === 'fixed' ? draft.weatherMin : 0,
      note: draft.note.trim(),
      tags: draft.tags,
      history: [...day.history, ...changes],
      updatedAt: now,
    });
  });

/* ---------- Einstellungen ---------- */

export const saveMeta = (patch: Partial<Meta>) => act(async (tx) => void (await tx.objectStore('meta').put({ ...(await getMeta(tx)), ...patch, id: 'meta' })));

export const saveProfile = (id: string, patch: Partial<Profile>) =>
  act(async (tx, now) => {
    const p = await tx.objectStore('profiles').get(id);
    if (!p) throw new UserError('Dieses Profil gibt es nicht mehr.');
    if (patch.name !== undefined && !cleanName(patch.name)) throw new UserError('Gib dem Profil einen Namen.');
    await tx.objectStore('profiles').put({ ...p, ...patch, id, updatedAt: now });
  });

export const addProfile = (name: string) =>
  act(async (tx, now) => {
    if (!cleanName(name)) throw new UserError('Gib dem Profil einen Namen.');
    const p = defaultProfile(newId(), cleanName(name), now);
    await tx.objectStore('profiles').put({ ...p, updatedAt: now });
    await tx.objectStore('schedules').put({ ...defaultSchedule(p.id), updatedAt: now });
  });

export const switchProfile = (id: string) =>
  act(async (tx) => {
    if (await tx.objectStore('running').get('current')) throw new UserError('Stoppe zuerst die laufende Erfassung.');
    await tx.objectStore('meta').put({ ...(await getMeta(tx)), activeProfileId: id });
  });

export const deleteProfile = (id: string) =>
  act(async (tx) => {
    const meta = await getMeta(tx);
    if (meta.activeProfileId === id) throw new UserError('Wechsle zuerst zu einem anderen Profil.');
    for (const name of ['schedules', 'entries', 'days', 'adjustments'] as const) {
      const s = tx.objectStore(name);
      for (const x of (await s.getAll()) as { id: string; profileId: string }[]) if (x.profileId === id) await s.delete(x.id);
    }
    await tx.objectStore('profiles').delete(id);
  });

export const saveSchedule = (s: Omit<Schedule, 'id' | 'updatedAt'>) =>
  act(async (tx, now) => {
    const all = await tx.objectStore('schedules').getAll();
    const same = all.find((x) => x.profileId === s.profileId && x.validFrom === s.validFrom);
    await tx.objectStore('schedules').put({ ...s, id: same?.id ?? newId(), updatedAt: now });
  });

export const deleteSchedule = (id: string) =>
  act(async (tx) => {
    const s = await tx.objectStore('schedules').get(id);
    const rest = (await tx.objectStore('schedules').getAll()).filter((x) => x.profileId === s?.profileId);
    if (rest.length < 2) throw new UserError('Die letzte Fassung der Sollstunden kann nicht gelöscht werden.');
    await tx.objectStore('schedules').delete(id);
  });

export const savePlace = (id: string | null, raw: string) =>
  act(async (tx, now) => {
    const name = cleanName(raw);
    if (!name) throw new UserError('Gib einen Namen für den Arbeitsort ein.');
    const all = await tx.objectStore('places').getAll();
    if (all.some((p) => p.id !== id && nameKey(p.name) === nameKey(name))) throw new UserError('Diesen Arbeitsort gibt es schon.');
    const old = all.find((p) => p.id === id);
    await tx.objectStore('places').put(old ? { ...old, name } : { id: newId(), name, lastUsed: now });
    const meta = await getMeta(tx);
    if (old && nameKey(meta.currentLocation) === nameKey(old.name)) await tx.objectStore('meta').put({ ...meta, currentLocation: name });
  });

export const deletePlace = (id: string) =>
  act(async (tx) => {
    const p = await tx.objectStore('places').get(id);
    const meta = await getMeta(tx);
    if (p && nameKey(meta.currentLocation) === nameKey(p.name)) await tx.objectStore('meta').put({ ...meta, currentLocation: '' });
    await tx.objectStore('places').delete(id);
  });

export const addAdjustment = (a: Omit<Adjustment, 'id' | 'updatedAt' | 'profileId'>) =>
  act(async (tx, now) => {
    if (!(a.minutes > 0)) throw new UserError('Trage eine Dauer größer als 0 ein.');
    const { activeProfileId } = await getMeta(tx);
    await tx.objectStore('adjustments').put({ ...a, note: a.note.trim(), id: newId(), profileId: activeProfileId, updatedAt: now });
  });

export const deleteAdjustment = (id: string) => act(async (tx) => void (await tx.objectStore('adjustments').delete(id)));

/* ---------- Sicherung ---------- */

export const restoreBackup = (incoming: AppData, mode: 'replace' | 'merge') =>
  act(async (tx): Promise<MergeResult | null> => {
    if (await tx.objectStore('running').get('current')) throw new UserError('Stoppe und speichere zuerst die laufende Erfassung.');
    if (mode === 'replace') {
      await replaceAll(tx, incoming);
      return null;
    }
    const result = mergeBackup(getState()!, incoming);
    await replaceAll(tx, result.data);
    return result;
  });

export const wipe = () => act(async (tx, now) => replaceAll(tx, { ...freshData(now), meta: { ...freshData(now).meta, installHintSeen: true } }));

/** Pausensumme der laufenden Erfassung in Minuten */
export const recordedPause = (r: Running, now: number): number => breakMinutes(r.breaks, r.stoppedAt ?? now);

export const neighbours = (data: AppData, profileId: string, date: ISODate): Entry[] =>
  data.entries.filter((e) => e.profileId === profileId && (e.date === addDays(date, -1) || e.date === addDays(date, 1)));
