/** IndexedDB mit versioniertem Schema. Jede Aktion ist eine Transaktion. */
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import { freshData, type Adjustment, type AppData, type DayRecord, type Entry, type Meta, type Place, type Profile, type Running, type Schedule } from '../core/types';

export interface Schema extends DBSchema {
  meta: { key: string; value: Meta };
  running: { key: string; value: Running };
  profiles: { key: string; value: Profile };
  schedules: { key: string; value: Schedule };
  entries: { key: string; value: Entry };
  days: { key: string; value: DayRecord };
  adjustments: { key: string; value: Adjustment };
  places: { key: string; value: Place };
}

export type Store = StoreNames<Schema>;
export type Tx = IDBPTransaction<Schema, Store[], 'readwrite'>;
type UpgradeTx = IDBPTransaction<Schema, Store[], 'versionchange'>;

export const STORES: Store[] = ['meta', 'running', 'profiles', 'schedules', 'entries', 'days', 'adjustments', 'places'];
const LISTS = ['profiles', 'schedules', 'entries', 'days', 'adjustments', 'places'] as const;

/**
 * Migrationen: Index 0 führt von Version 0 zu 1, Index 1 von 1 zu 2 und so weiter.
 * Bestehende Schritte nie ändern, sondern neue anhängen. Schritte dürfen keine Nutzerdaten löschen.
 */
export const MIGRATIONS: ((db: IDBPDatabase<Schema>, tx: UpgradeTx) => void | Promise<void>)[] = [
  (db) => {
    for (const name of STORES) db.createObjectStore(name, { keyPath: 'id' });
  },
];

let connection: Promise<IDBPDatabase<Schema>> | null = null;

export async function openWith(name: string, migrations: typeof MIGRATIONS): Promise<IDBPDatabase<Schema>> {
  const db = await openDB<Schema>(name, migrations.length, {
    async upgrade(database, oldVersion, _new, tx) {
      for (let v = oldVersion; v < migrations.length; v++) await migrations[v]!(database, tx as unknown as UpgradeTx);
    },
    blocking(_cur, _blocked, event) {
      (event.target as IDBDatabase).close();
      connection = null;
    },
    terminated() {
      connection = null;
    },
  });
  return db;
}

const open = () => {
  connection ??= openWith('dtime', MIGRATIONS).catch((e) => {
    connection = null;
    throw e;
  });
  return connection;
};

/** iOS trennt die Datenbank manchmal im Hintergrund. Dann einmal neu verbinden. */
async function withDb<T>(fn: (db: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
  try {
    return await fn(await open());
  } catch (e) {
    const err = e as Error;
    if (err?.name !== 'InvalidStateError' && !/connection|server lost/i.test(err?.message ?? '')) throw e;
    connection = null;
    return fn(await open());
  }
}

/** Führt `fn` in einer Schreibtransaktion aus. Kehrt erst zurück, wenn alles gespeichert ist. */
export function write<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withDb(async (db) => {
    const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' });
    try {
      const result = await fn(tx);
      await tx.done;
      return result;
    } catch (e) {
      tx.done.catch(() => {});
      try {
        tx.abort();
      } catch {
        /* schon beendet */
      }
      throw e;
    }
  });
}

export async function readAll(): Promise<AppData | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORES, 'readonly');
    const [meta, running, profiles, schedules, entries, days, adjustments, places] = await Promise.all([
      tx.objectStore('meta').get('meta'),
      tx.objectStore('running').get('current'),
      tx.objectStore('profiles').getAll(),
      tx.objectStore('schedules').getAll(),
      tx.objectStore('entries').getAll(),
      tx.objectStore('days').getAll(),
      tx.objectStore('adjustments').getAll(),
      tx.objectStore('places').getAll(),
    ]);
    await tx.done;
    if (!meta) return null;
    return { meta, running: running ?? null, profiles, schedules, entries, days, adjustments, places };
  });
}

/** Ersetzt den gesamten Datenbestand in einer einzigen Transaktion */
export async function replaceAll(tx: Tx, data: AppData): Promise<void> {
  await Promise.all(STORES.map((s) => tx.objectStore(s).clear()));
  const puts: Promise<unknown>[] = [tx.objectStore('meta').put(data.meta)];
  if (data.running) puts.push(tx.objectStore('running').put(data.running));
  for (const name of LISTS) for (const item of data[name]) puts.push(tx.objectStore(name).put(item as never));
  await Promise.all(puts);
}

/** Lädt alles und legt beim ersten Start die Voreinstellungen an */
export async function load(now: number): Promise<AppData> {
  const found = await readAll();
  if (found) return found;
  await write(async (tx) => {
    if (!(await tx.objectStore('meta').get('meta'))) await replaceAll(tx, freshData(now));
  });
  return (await readAll())!;
}
