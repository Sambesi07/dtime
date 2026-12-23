import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { totals } from '../../core/calc';
import { parseBackup, toBackup, type Backup } from '../../core/backup';
import { dayCount, deDate, hm, WEEKDAYS, num } from '../../core/format';
import { allTimesCsv } from '../../core/report';
import { checkPeriods, periodIn, restOfYear, scheduleFor, seasonOf } from '../../core/schedule';
import { clock, dateOf, isoWeek, monthStart, yearEnd, yearStart } from '../../core/time';
import { evaluate } from '../../core/calc';
import type { AppData, Place, Schedule, WeekRange } from '../../core/types';
import * as store from '../../data/store';
import { Icon } from '../icons';
import { ask, Count, Duration, errorText, Minutes, Note, run, Segmented, Sheet, toast, useData } from '../kit';
import { checkForUpdate } from '../pwa';
import { makeFile, ShareSheet, type Ready } from '../share';
import { AccountSheet } from './Uebersicht';

type Open = 'soll' | 'orte' | 'konto' | 'profile' | 'hilfe' | null;

export function backupFile(data: AppData): Ready {
  const now = Date.now();
  const stamp = `${dateOf(now)}_${clock(now).replace(':', '-')}`;
  return {
    file: makeFile(toBackup(data, now), `DTime_Sicherung_${stamp}.json`, 'application/json'),
    title: 'Sicherung ist fertig',
    hint: 'Speichere die Datei außerhalb der App, zum Beispiel in „Dateien“ auf iCloud Drive.',
    onDelivered: () => void run(() => store.saveMeta({ lastBackupAt: now }), 'Sicherung erstellt'),
  };
}

/** Eingaben sofort anzeigen, aber erst nach kurzer Pause speichern */
function useSaved<T>(value: T, save: (v: T) => Promise<unknown>): [T, (v: T) => void] {
  const [local, setLocal] = useState(value);
  const pending = useRef<{ timer: number; value: T } | null>(null);
  // Änderung von außen, etwa nach einer Wiederherstellung
  useEffect(() => {
    if (!pending.current) setLocal(() => value);
  }, [value]);
  const saveRef = useRef(save);
  saveRef.current = save;
  const flush = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    void run(() => saveRef.current(p.value));
  };
  useEffect(() => {
    const hide = () => document.hidden && flush();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      flush();
    };
  }, []);
  return [
    local,
    (v) => {
      setLocal(() => v);
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = { value: v, timer: window.setTimeout(flush, 500) };
    },
  ];
}

export function Einstellungen({ onInstallHelp }: { onInstallHelp: () => void }) {
  const { data, ev } = useData();
  const p = ev.profile;
  const [open, setOpen] = useState<Open>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [persisted, setPersisted] = useState<boolean | null | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useSaved(data.meta.personName, (personName) => store.saveMeta({ personName: personName.trim() }));

  const readPersist = async (request: boolean) => {
    const s = navigator.storage;
    if (!s?.persisted) return setPersisted(null);
    const ok = (await s.persisted()) || (request && !!(await s.persist?.()));
    setPersisted(ok);
    if (request) toast(ok ? 'Dauerhafter Speicher ist zugesagt' : 'Das Gerät hat noch nicht zugesagt', !ok);
  };
  useEffect(() => void readPersist(false).catch(() => setPersisted(null)), []);

  const schedule = scheduleFor(ev.today, data.schedules.filter((s) => s.profileId === p.id));
  const season = seasonOf(ev.today, schedule);
  const weekSum = (season === 'sommer' ? schedule.summer : schedule.winter).reduce((a, b) => a + b, 0);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 50_000_000) toast('Die Datei ist zu groß für eine DTime-Sicherung.', true);
      else setBackup(parseBackup(await file.text()));
    } catch (e) {
      toast(errorText(e), true);
    }
    if (fileInput.current) fileInput.current.value = '';
  };
  const exportCsv = () => {
    const evs = data.profiles.map((x) => evaluate(data, x.id, ev.today));
    const text = allTimesCsv(evs, data.running, (e) =>
      [...data.days, ...data.entries, ...data.adjustments].reduce((m, d) => (d.profileId === e.profile.id && d.date > m ? d.date : m), ev.today),
    );
    setReady({ file: makeFile(text, `DTime_Alle-Zeiten_${ev.today}.csv`, 'text/csv'), title: 'CSV ist fertig' });
  };
  const wipe = async () => {
    if (!(await ask({ title: 'Alle Daten löschen?', text: 'Alle Zeiten, Orte und Einstellungen auf diesem Gerät werden gelöscht. Erstelle vorher eine Sicherung.', yes: 'Weiter', danger: true }))) return;
    if (!(await ask({ title: 'Wirklich endgültig löschen?', text: 'Das lässt sich nicht rückgängig machen.', yes: 'Endgültig löschen', danger: true }))) return;
    if (await run(store.wipe, 'Alle Daten gelöscht')) location.reload();
  };

  return (
    <div class="page">
      <div class="page-head"><h1>Einstellungen</h1></div>

      <section class="card">
        <label class="field">Name auf dem Stundennachweis
          <input type="text" autocomplete="name" value={name} maxLength={120} placeholder="Vor- und Nachname" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
      </section>

      <section class="card">
        <h2>Arbeitszeit</h2>
        <button type="button" class="row-btn" onClick={() => setOpen('soll')}>
          <span>Wöchentliche Sollstunden<small>{season === 'sommer' ? 'Sommer' : 'Winter'}: {hm(weekSum)} Std.</small></span>
          <Icon name="right" size={20} />
        </button>
        <ProfileNumbers key={`${p.id}-${p.updatedAt}`} />
        <button type="button" class="row-btn" onClick={() => setOpen('konto')}>
          <span>Überstunden und Anfangswert<small>Stand heute: {hm(ev.balanceAt(ev.today), true)} Std.</small></span>
          <Icon name="right" size={20} />
        </button>
        <button type="button" class="row-btn" onClick={() => setOpen('orte')}>
          <span>Arbeitsorte verwalten<small>{data.places.length} gespeichert</small></span>
          <Icon name="right" size={20} />
        </button>
      </section>

      <section class="card">
        <h2>Datensicherung</h2>
        <p class="muted">{data.meta.lastBackupAt ? `Letzte Sicherung: ${deDate(dateOf(data.meta.lastBackupAt))}, ${clock(data.meta.lastBackupAt)} Uhr` : 'Letzte Sicherung: noch keine'}</p>
        <button type="button" class="btn primary" onClick={() => setReady(backupFile(data))}>Sicherung erstellen</button>
        <button type="button" class="btn" onClick={() => fileInput.current?.click()}>Sicherung wiederherstellen</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="Sicherungsdatei" onChange={(e) => pickFile(e.currentTarget.files?.[0])} />
        <button type="button" class="btn" onClick={exportCsv}>Alle Zeiten als CSV</button>
      </section>

      <section class="card">
        <h2>App</h2>
        <div class="row">
          <span>
            Dauerhafter Speicher
            <small>{persisted === undefined ? 'Wird geprüft' : persisted === null ? 'Dieser Browser gibt darüber keine Auskunft.' : persisted ? 'Zugesagt. Das Gerät löscht deine Daten nicht von selbst.' : 'Nicht zugesagt. Nutze die App vom Home-Bildschirm und sichere regelmäßig.'}</small>
          </span>
          {persisted === false ? <button type="button" class="chip" onClick={() => readPersist(true)}>Anfordern</button> : <Icon name={persisted ? 'check' : 'warn'} size={20} />}
        </div>
        <button type="button" class="row-btn" onClick={onInstallHelp}><span>Zum Home-Bildschirm hinzufügen<small>So bleibt alles an einem Ort</small></span><Icon name="right" size={20} /></button>
        <button type="button" class="row-btn" onClick={() => setOpen('profile')}><span>Profile und Jobs<small>{data.profiles.length > 1 ? `Aktiv: ${p.name}` : 'Nur bei mehreren Jobs nötig'}</small></span><Icon name="right" size={20} /></button>
        <button type="button" class="row-btn" onClick={() => void checkForUpdate().then((t) => toast(t))}><span>Version {__APP_VERSION__}<small>Nach Update suchen</small></span><Icon name="right" size={20} /></button>
        <p class="muted">Alle Daten bleiben auf diesem Gerät. Es gibt kein Konto, keine Werbung und kein Tracking.</p>
      </section>

      <button type="button" class="btn danger-outline" onClick={wipe}><Icon name="trash" size={20} /> Alle Daten löschen</button>

      {open === 'soll' && <ScheduleSheet onClose={() => setOpen(null)} />}
      {open === 'orte' && <PlacesSheet onClose={() => setOpen(null)} />}
      {open === 'konto' && <AccountSheet onClose={() => setOpen(null)} />}
      {open === 'profile' && <ProfilesSheet onClose={() => setOpen(null)} />}
      {ready && <ShareSheet ready={ready} onClose={() => setReady(null)} />}
      {backup && <RestoreSheet backup={backup} onClose={() => setBackup(null)} />}
    </div>
  );
}

function ProfileNumbers() {
  const { ev } = useData();
  const p = ev.profile;
  const [pause, setPause] = useSaved(p.defaultPauseMin, (defaultPauseMin) => store.saveProfile(p.id, { defaultPauseMin }));
  const [days, setDays] = useSaved(p.vacationDays, (vacationDays) => store.saveProfile(p.id, { vacationDays }));
  const used = totals(ev.range(yearStart(ev.today), yearEnd(ev.today))).urlaub;
  return (
    <>
      <Minutes label="Standardpausenzeit" value={pause} max={240} onChange={setPause} />
      <Count label="Urlaubsanspruch pro Jahr in Tagen" value={days} max={366} onChange={setDays} />
      <p class="muted">{ev.today.slice(0, 4)}: {dayCount(used)} genommen oder geplant, <strong>{num(days - used)} übrig</strong></p>
    </>
  );
}

/* ---------- Sollstunden ---------- */

const MONTHS_SHORT = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const two = (n: number) => String(n).padStart(2, '0');

/** Beginn oder Ende eines Zeitraums, wahlweise als KW oder als Datum */
function Edge({ side, range, year, onChange }: { side: 'from' | 'to'; range: WeekRange; year: number; onChange: (r: WeekRange) => void }) {
  const word = side === 'from' ? 'Von' : 'Bis';
  const key = side === 'from' ? 'fromDay' : 'toDay';
  const day = range[key];
  const [m, d] = (day ?? '01-01').split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(2025, m, 0)).getUTCDate();
  const setDay = (month: number, n: number) => {
    const value = `${two(month)}-${two(Math.min(n, new Date(Date.UTC(2025, month, 0)).getUTCDate()))}`;
    onChange({ ...range, [side]: isoWeek(`${year}-${value}`).week, [key]: value });
  };
  const setMode = (mode: 'kw' | 'datum') => {
    if (mode === (day ? 'datum' : 'kw')) return;
    if (mode === 'kw') return onChange({ ...range, [key]: undefined });
    // Das Datum beginnt dort, wo die KW gerade liegt
    const at = side === 'from' ? periodIn({ from: range.from, to: range.from }, year).from : periodIn({ from: range.to, to: range.to }, year).to;
    setDay(Number(at.slice(5, 7)), Number(at.slice(8)));
  };
  return (
    <div class="edge">
      <Segmented label={`${word}: KW oder Datum`} value={day ? 'datum' : 'kw'} options={[['kw', 'KW'], ['datum', 'Datum']]} onChange={setMode} />
      {day ? (
        <div class="field" role="group" aria-label={`${word} Datum`}>
          <span>{word} Datum</span>
          <div class="day-month">
            <select aria-label={`${word} Tag`} value={d} onChange={(e) => setDay(m, Number(e.currentTarget.value))}>
              {Array.from({ length: last }, (_, i) => <option key={i} value={i + 1}>{i + 1}.</option>)}
            </select>
            <select aria-label={`${word} Monat`} value={m} onChange={(e) => setDay(Number(e.currentTarget.value), d)}>
              {MONTHS_SHORT.map((t, i) => <option key={t} value={i + 1}>{t}</option>)}
            </select>
          </div>
        </div>
      ) : (
        <Count label={`${word} KW`} value={range[side]} min={1} max={53} onChange={(v) => onChange({ ...range, [side]: v })} />
      )}
    </div>
  );
}

const isEmpty = (d: AppData, profileId: string) => ![...d.entries, ...d.days, ...d.adjustments].some((x) => x.profileId === profileId);

function ScheduleSheet({ onClose }: { onClose: () => void }) {
  const { data, ev } = useData();
  const id = ev.profile.id;
  const all = data.schedules.filter((s) => s.profileId === id).sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1));
  const current = scheduleFor(ev.today, all);
  const [tab, setTab] = useState<'sommer' | 'winter'>(seasonOf(ev.today, current));
  const [draft, setDraft] = useState<Schedule>(current);
  const fresh = isEmpty(data, id);
  const [from, setFrom] = useState(ev.today);
  const hours = tab === 'sommer' ? draft.summer : draft.winter;
  const weeks = tab === 'sommer' ? draft.summerWeeks : draft.winterWeeks;
  const year = Number(ev.today.slice(0, 4));
  const problems = useMemo(() => checkPeriods(draft.summerWeeks, draft.winterWeeks, year), [draft.summerWeeks, draft.winterWeeks, year]);
  const other = tab === 'sommer' ? 'Winter' : 'Sommer';
  const joined = tab === 'sommer' ? { summerWeeks: weeks, winterWeeks: restOfYear(weeks) } : { summerWeeks: restOfYear(weeks), winterWeeks: weeks };
  const period = periodIn(weeks, year);
  const byWeek = [draft.summerWeeks, draft.winterWeeks].some((r) => !r.fromDay || !r.toDay);
  const same = (s: Schedule) => JSON.stringify([s.summer, s.winter, s.summerWeeks, s.winterWeeks]);
  const dirty = same(draft) !== same(current);

  const setHours = (i: number, v: number) => {
    const next = hours.map((x, j) => (j === i ? v : x));
    setDraft({ ...draft, ...(tab === 'sommer' ? { summer: next } : { winter: next }) });
  };
  const setWeeks = (r: WeekRange) => setDraft({ ...draft, ...(tab === 'sommer' ? { summerWeeks: r } : { winterWeeks: r }) });
  const close = async () => {
    if (!dirty || (await ask({ title: 'Änderungen verwerfen?', text: 'Die neuen Sollstunden sind noch nicht gespeichert.', yes: 'Verwerfen', no: 'Weiter bearbeiten', danger: true }))) onClose();
  };
  const save = async () => {
    const validFrom = fresh ? '1970-01-01' : from;
    if (validFrom < monthStart(ev.today) && !fresh) {
      const ok = await ask({ title: 'Frühere Monate ändern?', text: `Ab dem ${deDate(validFrom)} wird mit den neuen Sollstunden gerechnet. Das ändert auch abgeschlossene Monate.`, yes: 'Trotzdem speichern' });
      if (!ok) return;
    }
    if (await run(() => store.saveSchedule({ ...draft, profileId: id, validFrom }), 'Sollstunden gespeichert')) onClose();
  };

  return (
    <Sheet title="Wöchentliche Sollstunden" onClose={close} footer={<button type="button" class="btn primary" disabled={!dirty || problems.length > 0} onClick={save}>Speichern</button>}>
      <Segmented label="Jahreszeit" value={tab} options={[['sommer', 'Sommer'], ['winter', 'Winter']]} onChange={setTab} />
      <div class="weeks">
        <Edge key={`${tab}v`} side="from" range={weeks} year={year} onChange={setWeeks} />
        <Edge key={`${tab}b`} side="to" range={weeks} year={year} onChange={setWeeks} />
      </div>
      {problems.map((t) => <Note bad key={t}>{t}</Note>)}
      {problems.length > 0 && checkPeriods(joined.summerWeeks, joined.winterWeeks, year).length === 0 && (
        <button type="button" class="btn" onClick={() => setDraft({ ...draft, ...joined })}>{other} passend anschließen</button>
      )}
      <p class="muted">Gilt jedes Jahr, {year} vom {deDate(period.from)} bis {deDate(period.to)}.{byWeek ? ' KW 53 gehört immer zum Winter.' : ''}</p>
      <div class="week-hours">
        {WEEKDAYS.map((w, i) => <Duration key={`${tab}${w}`} label={w} value={hours[i]!} max={1440} onChange={(v) => setHours(i, v)} />)}
      </div>
      <p class="sum-line">Wochensumme <strong class="num-tab">{hm(hours.reduce((a, b) => a + b, 0))} Std.</strong></p>
      {fresh ? (
        <p class="muted">Es gibt noch keine Zeiten, deshalb gelten die Stunden von Anfang an.</p>
      ) : (
        <>
          <label class="field">Gültig ab<input type="date" value={from} onInput={(e) => e.currentTarget.value && setFrom(e.currentTarget.value)} /></label>
          <p class="muted">Tage vor diesem Datum behalten ihre bisherigen Sollstunden.</p>
        </>
      )}
      {all.length > 1 && (
        <>
          <h3>Gespeicherte Fassungen</h3>
          <ul class="ledger">
            {all.map((s) => (
              <li key={s.id}>
                <span>
                  <strong>{s.validFrom === '1970-01-01' ? 'Von Anfang an' : `Ab ${deDate(s.validFrom)}`}</strong>
                  <small>Sommer {hm(s.summer.reduce((a, b) => a + b, 0))}, Winter {hm(s.winter.reduce((a, b) => a + b, 0))} Std. pro Woche</small>
                </span>
                {s.validFrom !== '1970-01-01' && (
                  <button
                    type="button"
                    class="round"
                    aria-label={`Fassung ab ${deDate(s.validFrom)} löschen`}
                    onClick={async () => {
                      if (await ask({ title: 'Fassung löschen?', text: `Ab dem ${deDate(s.validFrom)} gelten dann wieder die vorherigen Sollstunden.`, yes: 'Löschen', danger: true })) {
                        if (await run(() => store.deleteSchedule(s.id), 'Fassung gelöscht')) onClose();
                      }
                    }}
                  >
                    <Icon name="trash" size={20} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}

/* ---------- Arbeitsorte ---------- */

function PlacesSheet({ onClose }: { onClose: () => void }) {
  const { data } = useData();
  const [edit, setEdit] = useState<Place | null>(null);
  const [text, setText] = useState('');
  const save = async () => {
    if (await run(() => store.savePlace(edit?.id ?? null, text), 'Arbeitsort gespeichert')) {
      setEdit(null);
      setText('');
    }
  };
  return (
    <Sheet title="Arbeitsorte" sub="Vorhandene Einträge behalten ihren bisherigen Ort." onClose={onClose}>
      <form class="inline-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label class="field">{edit ? `„${edit.name}“ umbenennen` : 'Neuer Ort'}<input type="text" value={text} maxLength={120} autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} /></label>
        <button class="btn primary" disabled={!text.trim()}>{edit ? 'Umbenennen' : 'Hinzufügen'}</button>
        {edit && <button type="button" class="btn" onClick={() => { setEdit(null); setText(''); }}>Abbrechen</button>}
      </form>
      {data.places.length === 0 && <p class="muted">Noch keine Arbeitsorte. Orte aus der Zeiterfassung erscheinen hier von selbst.</p>}
      <ul class="ledger">
        {[...data.places].sort((a, b) => a.name.localeCompare(b.name, 'de')).map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <button type="button" class="round" aria-label={`${p.name} umbenennen`} onClick={() => { setEdit(p); setText(p.name); }}><Icon name="pencil" size={20} /></button>
            <button
              type="button"
              class="round"
              aria-label={`${p.name} löschen`}
              onClick={async () => {
                if (await ask({ title: 'Arbeitsort löschen?', text: `„${p.name}“ verschwindet aus der Auswahl. Alte Einträge behalten den Ort.`, yes: 'Löschen', danger: true })) await run(() => store.deletePlace(p.id), 'Arbeitsort gelöscht');
              }}
            >
              <Icon name="trash" size={20} />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/* ---------- Profile ---------- */

function ProfilesSheet({ onClose }: { onClose: () => void }) {
  const { data, ev } = useData();
  const [edit, setEdit] = useState<string | null>(null);
  const [text, setText] = useState('');
  const save = async () => {
    const id = edit;
    if (await run(() => (id ? store.saveProfile(id, { name: text.trim() }) : store.addProfile(text)), 'Profil gespeichert')) {
      setEdit(null);
      setText('');
    }
  };
  return (
    <Sheet title="Profile und Jobs" sub="Jedes Profil hat eigene Zeiten, Sollstunden und Urlaubstage." onClose={onClose}>
      <ul class="ledger">
        {data.profiles.map((p) => {
          const active = p.id === ev.profile.id;
          return (
            <li key={p.id}>
              <button type="button" class="pick" aria-pressed={active} onClick={() => !active && run(() => store.switchProfile(p.id), `Profil: ${p.name}`)}>
                {active && <Icon name="check" size={20} />}<span>{p.name}<small>{active ? 'Aktiv' : 'Antippen zum Wechseln'}</small></span>
              </button>
              <button type="button" class="round" aria-label={`${p.name} umbenennen`} onClick={() => { setEdit(p.id); setText(p.name); }}><Icon name="pencil" size={20} /></button>
              {!active && (
                <button
                  type="button"
                  class="round"
                  aria-label={`${p.name} löschen`}
                  onClick={async () => {
                    if (await ask({ title: 'Profil löschen?', text: `Alle Zeiten von „${p.name}“ werden endgültig gelöscht.`, yes: 'Profil löschen', danger: true })) await run(() => store.deleteProfile(p.id), 'Profil gelöscht');
                  }}
                >
                  <Icon name="trash" size={20} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <form class="inline-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label class="field">{edit ? 'Neuer Name' : 'Weiteres Profil'}<input type="text" value={text} maxLength={80} placeholder="z. B. Nebenjob" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} /></label>
        <button class="btn primary" disabled={!text.trim()}>{edit ? 'Umbenennen' : 'Hinzufügen'}</button>
        {edit && <button type="button" class="btn" onClick={() => { setEdit(null); setText(''); }}>Abbrechen</button>}
      </form>
    </Sheet>
  );
}

/* ---------- Wiederherstellen ---------- */

function RestoreSheet({ backup, onClose }: { backup: Backup; onClose: () => void }) {
  const { data } = useData();
  const [mode, setMode] = useState<'replace' | 'merge'>('merge');
  const d = backup.data;
  const dates = [...d.entries, ...d.days.filter((x) => x.kind)].map((x) => x.date).sort();
  const go = async () => {
    if (mode === 'replace' && (data.entries.length || data.days.length)) {
      if (!(await ask({ title: 'Alle jetzigen Daten ersetzen?', text: `${data.entries.length} Zeiteinträge auf diesem Gerät werden durch die Sicherung ersetzt.`, yes: 'Ersetzen', danger: true }))) return;
    }
    let text = '';
    const ok = await run(async () => {
      const r = await store.restoreBackup(d, mode);
      text = r ? `${r.added} neu, ${r.updated} aktualisiert${r.overlapping ? `. ${r.overlapping} Einträge überschneiden sich, prüfe sie im Kalender` : ''}` : 'Sicherung wiederhergestellt';
    });
    if (ok) {
      toast(text);
      onClose();
    }
  };
  return (
    <Sheet title="Sicherung wiederherstellen" sub={`Erstellt am ${deDate(dateOf(backup.exportedAt))}, ${clock(backup.exportedAt)} Uhr`} onClose={onClose} footer={<button type="button" class="btn primary" onClick={go}>{mode === 'merge' ? 'Zusammenführen' : 'Ersetzen'}</button>}>
      <dl class="facts">
        <div><dt>Name</dt><dd>{d.meta.personName || 'nicht eingetragen'}</dd></div>
        <div><dt>Zeitraum</dt><dd>{dates.length ? `${deDate(dates[0]!)} bis ${deDate(dates.at(-1)!)}` : 'keine Einträge'}</dd></div>
        <div><dt>Zeiteinträge</dt><dd>{d.entries.length}</dd></div>
        <div><dt>Abwesenheitstage</dt><dd>{d.days.filter((x) => x.kind).length}</dd></div>
        <div><dt>Arbeitsorte</dt><dd>{d.places.length}</dd></div>
        <div><dt>Profile</dt><dd>{d.profiles.map((p) => p.name).join(', ')}</dd></div>
      </dl>
      <Segmented label="Art der Wiederherstellung" value={mode} options={[['merge', 'Zusammenführen'], ['replace', 'Ersetzen']]} onChange={setMode} />
      <p class="muted">{mode === 'merge' ? 'Behält deine jetzigen Daten und ergänzt sie. Bei gleichen Einträgen gilt die neuere Fassung. Gelöschte Einträge können zurückkehren.' : 'Löscht alle jetzigen Daten auf diesem Gerät und übernimmt nur die Sicherung.'}</p>
    </Sheet>
  );
}
