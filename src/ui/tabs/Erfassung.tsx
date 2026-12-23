import { useMemo, useState } from 'preact/hooks';
import { computeDay, elapsedMs, expectedEnd, FORGOTTEN_MS, isPaused, planAbsence, suggestPause, type Evaluation } from '../../core/calc';
import { cleanName, dayCount, deDate, hm, hms, KIND_LABEL, kindLabel, longDate, nameKey, num, statusLabel, WEEKDAYS_SHORT } from '../../core/format';
import { addDays, clock, dateOf, HOUR, toUtc, weekday } from '../../core/time';
import { cleanHalf, type Half, type Kind, type Running } from '../../core/types';
import * as store from '../../data/store';
import { Icon, KindSymbol, weatherTone, type Tone } from '../icons';
import { ask, Count, HalfPicker, Minutes, Note, run, Sheet, toast, Toggle, useData, useNow } from '../kit';

/** Schon gespeicherte Blöcke des Tages, zu dem die Erfassung gehört */
function booked(ev: Evaluation, date: string) {
  const d = ev.day(date);
  return { day: d, gross: d.gross, pause: d.pause, net: d.net };
}

export function useLive(now: number) {
  const { data, ev } = useData();
  const r = data.running?.profileId === ev.profile.id ? data.running : null;
  const date = r ? dateOf(r.start) : ev.today;
  const b = booked(ev, date);
  const ms = (r ? elapsedMs(r, now) : 0) + b.net * 60_000;
  const holiday = b.day.kind === 'feiertag' && !b.day.half;
  const soll = b.day.workSoll;
  const end =
    r && soll > 0
      ? expectedEnd({
          start: r.start,
          soll,
          standardPause: ev.profile.defaultPauseMin,
          recorded: store.recordedPause(r, now),
          bookedPause: b.pause,
          bookedGross: b.gross,
        })
      : null;
  return { running: r, date, day: b.day, ms, soll, holiday, end, progress: soll > 0 ? ms / (soll * 60_000) : ms > 0 ? 1 : 0 };
}

export function Erfassung() {
  const { data } = useData();
  const [sheet, setSheet] = useState<'ort' | 'weg' | null>(null);
  const [checked, setChecked] = useState(0);
  const [busy, setBusy] = useState(false);
  const now = useNow(data.running && data.running.stoppedAt === null ? 1000 : 15_000);
  const live = useLive(now);
  const { running: r, day } = live;
  const active = r !== null && r.stoppedAt === null;
  const paused = active && isPaused(r);
  const location = r ? r.location : data.meta.currentLocation;

  const press = async () => {
    if (busy) return;
    setBusy(true);
    if (active) await run(store.stopWork);
    else {
      const ok = await run(store.startWork);
      if (ok) void navigator.storage?.persist?.().catch(() => {});
    }
    setBusy(false);
  };

  return (
    <div class="start">
      <div class="start-time" aria-live="off">
        {active ? (
          <>
            <strong class="huge num-tab">{hms(elapsedMs(r, now))}</strong>
            <p class={paused ? 'paused' : 'muted'}>
              {paused ? <><Icon name="pause" size={18} /> Pause seit {clock(r.breaks.at(-1)!.start)}</> : day.net > 0 ? `Heute insgesamt ${hm(Math.floor(live.ms / 60_000))} Std.` : 'Arbeitszeit läuft'}
            </p>
          </>
        ) : (
          <>
            <strong class="huge num-tab">{hm(day.net)}</strong>
            <p class="muted">{day.net > 0 ? 'Std. heute gearbeitet' : live.holiday ? 'Heute ist Feiertag' : live.soll > 0 ? `Heute sind ${hm(live.soll)} Std. geplant` : 'Heute sind keine Stunden geplant'}</p>
          </>
        )}
      </div>

      <button type="button" class={`tact ${active ? 'on' : ''} ${paused ? 'rest' : ''}`} onClick={press} disabled={busy}>
        <span class="tact-ring" aria-hidden="true" />
        <span class="tact-cap">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <defs>
              <linearGradient id="tact-play" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcff55" /><stop offset="1" stop-color="#a6d600" /></linearGradient>
              <linearGradient id="tact-stop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a55" /><stop offset="1" stop-color="#d31f25" /></linearGradient>
            </defs>
            <path class="tact-play" d="M15 9.5v29L39.5 24z" fill="url(#tact-play)" stroke="url(#tact-play)" stroke-width="4" stroke-linejoin="round" />
            <rect class="tact-stop" x="9" y="9" width="30" height="30" rx="4.5" fill="url(#tact-stop)" />
          </svg>
          <span>{active ? 'Stopp' : 'Start'}</span>
        </span>
      </button>

      <div class="start-info">
        {active && (
          <>
            <button type="button" class="pause-btn" onClick={() => run(store.togglePause)}>
              <Icon name={paused ? 'play' : 'pause'} size={18} />
              {paused ? 'Fortsetzen' : 'Pause'}
            </button>
            <dl>
              <div><dt>Beginn</dt><dd>{clock(r.start)}</dd></div>
              <div>
                <dt>{live.end ? 'Ende voraussichtlich' : 'Ende'}</dt>
                <dd>{live.end ? <>{clock(live.end.at)} <small>inkl. {live.end.pause} min Pause</small></> : <small>{live.holiday ? 'Feiertag, zählt als Überstunden' : 'kein Tagessoll'}</small>}</dd>
              </div>
            </dl>
          </>
        )}
      </div>

      <div class="duo">
        <button type="button" class="tile" onClick={() => setSheet('ort')}>
          <Icon name="pin" />
          <span>Arbeitsort</span>
          <small>{location || 'Nicht gewählt'}</small>
        </button>
        <button type="button" class="tile" onClick={() => setSheet('weg')}>
          <Icon name="away" />
          <span>Abwesenheit</span>
          <small>{day.kind ? `Heute: ${kindLabel(day.kind, day.half)}` : 'Eintragen'}</small>
        </button>
      </div>

      {sheet === 'ort' && <LocationSheet current={location} onClose={() => setSheet(null)} />}
      {sheet === 'weg' && <AbsenceSheet onClose={() => setSheet(null)} />}
      {r && r.stoppedAt !== null && <StopSheet key={r.stoppedAt} r={r} />}
      {active && now - r.start > FORGOTTEN_MS && checked !== r.start && <ForgottenSheet r={r} onRunning={() => setChecked(r.start)} />}
    </div>
  );
}

/* ---------- Nach dem Stopp ---------- */

function StopSheet({ r }: { r: Running }) {
  const { ev } = useData();
  const date = dateOf(r.start);
  const end = r.stoppedAt!;
  const before = booked(ev, date);
  const recorded = store.recordedPause(r, end);
  const { soll, season } = ev.target(date);
  const [pause, setPause] = useState(() => suggestPause({ recorded, booked: before.pause, standard: ev.profile.defaultPauseMin }));
  const [open, setOpen] = useState(false);
  const [rest, setRest] = useState(before.day.record?.weather === 'rest');
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);

  const kind = before.day.kind;
  const result = computeDay({
    date,
    soll,
    season,
    entries: [...before.day.entries, { start: r.start, end, pauseMin: Math.max(0, pause - before.pause) }],
    record: { kind, half: before.day.half, weather: rest ? 'rest' : 'none', weatherMin: 0 },
    open: false,
  });
  const reversed = end <= r.start;
  const save = async () => {
    setBusy(true);
    await run(() => store.saveStopped({ dayPause: pause, rest }), 'Arbeitszeit gespeichert');
    setBusy(false);
  };

  return (
    <Sheet
      title={`Gestoppt um ${clock(end)}`}
      sub={date === ev.today ? undefined : `Schicht vom ${longDate(date)}`}
      footer={
        <>
          <button type="button" class="btn primary" disabled={busy || reversed} onClick={save}>Speichern</button>
          <button type="button" class="btn" onClick={() => run(store.continueWork)}>Weiterarbeiten</button>
        </>
      }
    >
      <h3>Wie lange hast du heute Pause gemacht?</h3>
      <div class="duo">
        <button type="button" class={`tile tile-pause ${open ? 'on' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="pause" />
          <strong>{pause} min</strong>
          <small>{open ? 'Unten anpassen' : 'Antippen zum Ändern'}</small>
        </button>
        <label class={`tile tile-switch ${rest ? 'on' : ''}`}>
          <Icon name={season === 'winter' ? 'snow' : 'rain'} />
          <span>Rest Schlechtwetter</span>
          <small>{rest ? 'An' : 'Aus'}</small>
          <input type="checkbox" role="switch" checked={rest} onChange={(e) => setRest(e.currentTarget.checked)} />
        </label>
      </div>
      {open && (
        <div class="card soft">
          <Minutes label="Pause heute" value={pause} min={before.pause} onChange={setPause} />
          <div class="chips">
            {[0, 15, 30, 45, 60].filter((m) => m >= before.pause).map((m) => (
              <button type="button" key={m} class="chip" aria-pressed={m === pause} onClick={() => setPause(m)}>{m === 0 ? 'Keine' : `${m} min`}</button>
            ))}
          </div>
        </div>
      )}
      {recorded > 0 && <p class="muted">Mit der Pausentaste erfasst: {recorded} min. Diese Zeit wird nur einmal abgezogen.</p>}
      {before.pause > 0 && <p class="muted">Davon sind {before.pause} min schon im früheren Arbeitsblock gebucht.</p>}

      <div class="preview" aria-live="polite">
        <div><span>Arbeitszeit</span><strong>{hm(result.net)}</strong></div>
        <div><span>Pause</span><strong>{hm(pause)}</strong></div>
        <div><span>Schlechtwetter</span><strong>{hm(result.weather)}</strong></div>
      </div>
      {before.day.entries.length > 0 && <p class="muted">Summe für den ganzen Tag aus {before.day.entries.length + 1} Arbeitsblöcken.</p>}
      {rest && result.weather === 0 && <p class="muted">Das Tagessoll ist schon erreicht, es bleibt keine Zeit für Schlechtwetter.</p>}
      {!reversed && result.gross < pause && <Note>Die Pause ist länger als die Arbeitszeit. Es werden 0:00 Std. gespeichert.</Note>}
      {reversed && <Note bad>Das Ende liegt nicht nach dem Beginn. Korrigiere die Zeiten.</Note>}

      {edit || reversed ? (
        <TimesForm r={r} end={end} onDone={() => setEdit(false)} />
      ) : (
        <button type="button" class="row-btn" onClick={() => setEdit(true)}>
          <span>{clock(r.start)} bis {clock(end)}{dateOf(end) !== date && ' (Folgetag)'}</span>
          <span class="link">Zeiten ändern</span>
        </button>
      )}
      <button
        type="button"
        class="text-btn danger-text"
        onClick={async () => {
          if (await ask({ title: 'Erfassung verwerfen?', text: `Die Zeit von ${clock(r.start)} bis ${clock(end)} wird nicht gespeichert.`, yes: 'Verwerfen', danger: true })) {
            await run(store.discardRunning, 'Erfassung verworfen');
          }
        }}
      >
        Erfassung verwerfen
      </button>
    </Sheet>
  );
}

function TimesForm({ r, end, onDone }: { r: Running; end: number; onDone: () => void }) {
  const date = dateOf(r.start);
  const [from, setFrom] = useState(clock(r.start));
  const [to, setTo] = useState(clock(end));
  const [next, setNext] = useState(dateOf(end) > date);
  const start = from === clock(r.start) ? r.start : toUtc(date, from || '00:00');
  const endDate = next ? addDays(date, 1) : date;
  const stop = to === clock(end) && dateOf(end) === endDate ? end : toUtc(endDate, to || '00:00', start);
  const reversed = stop <= start;
  return (
    <div class="card soft">
      <div class="duo">
        <label class="field">Beginn<input type="time" value={from} onInput={(e) => setFrom(e.currentTarget.value)} /></label>
        <label class="field">Ende<input type="time" value={to} onInput={(e) => setTo(e.currentTarget.value)} /></label>
      </div>
      {(reversed || next) && <Toggle label="Ende am Folgetag" hint={deDate(addDays(date, 1))} checked={next} onChange={setNext} />}
      {reversed && <Note bad>Das Ende liegt nicht nach dem Beginn.</Note>}
      <button
        type="button"
        class="btn"
        disabled={reversed || !from || !to}
        onClick={async () => {
          if (await run(() => store.correctRunning({ start, end: stop }), 'Zeiten korrigiert')) onDone();
        }}
      >
        Zeiten übernehmen
      </button>
    </div>
  );
}

function ForgottenSheet({ r, onRunning }: { r: Running; onRunning: () => void }) {
  const { ev } = useData();
  const [edit, setEdit] = useState(false);
  const date = dateOf(r.start);
  const { soll } = ev.target(date);
  const guess = r.start + ((soll || 450) + ev.profile.defaultPauseMin) * 60_000;
  return (
    <Sheet
      title="Hast du den Stopp vergessen?"
      sub={`Die Erfassung läuft seit ${longDate(date)}, ${clock(r.start)} Uhr.`}
      onClose={onRunning}
      footer={
        !edit && (
          <>
            <button type="button" class="btn primary" onClick={() => setEdit(true)}>Ende nachtragen</button>
            <button type="button" class="btn" onClick={onRunning}>Ich arbeite noch</button>
          </>
        )
      }
    >
      {edit ? <TimesForm r={r} end={guess} onDone={() => {}} /> : <p>Das sind schon mehr als {Math.floor((Date.now() - r.start) / HOUR)} Stunden. Trage das richtige Ende nach oder arbeite weiter.</p>}
    </Sheet>
  );
}

/* ---------- Arbeitsort ---------- */

function LocationSheet({ current, onClose }: { current: string; onClose: () => void }) {
  const { data } = useData();
  const [text, setText] = useState('');
  const places = [...data.places].sort((a, b) => b.lastUsed - a.lastUsed).filter((p) => nameKey(p.name).includes(nameKey(text)));
  const choose = async (name: string) => {
    if (await run(() => store.setLocation(name), name ? `Arbeitsort: ${cleanName(name)}` : 'Kein Arbeitsort gewählt')) onClose();
  };
  return (
    <Sheet title="Arbeitsort" onClose={onClose}>
      <form
        class="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (cleanName(text)) void choose(text);
        }}
      >
        <label class="field">
          Neuer Ort
          <input type="text" value={text} maxLength={120} placeholder="z. B. Hauptstraße 5, Köln" enterKeyHint="done" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} />
        </label>
        <button class="btn primary" disabled={!cleanName(text)}>Übernehmen</button>
      </form>
      {places.length > 0 && <h3>Bisherige Orte</h3>}
      <div class="list">
        {places.map((p) => (
          <button type="button" key={p.id} class="row-btn" aria-pressed={nameKey(p.name) === nameKey(current)} onClick={() => choose(p.name)}>
            <span>{p.name}</span>
            {nameKey(p.name) === nameKey(current) && <Icon name="check" size={20} />}
          </button>
        ))}
        {current && <button type="button" class="row-btn" onClick={() => choose('')}><span class="muted">Ohne Arbeitsort</span></button>}
      </div>
    </Sheet>
  );
}

/* ---------- Abwesenheit ---------- */

const KINDS: Kind[] = ['krank', 'schlechtwetter', 'urlaub', 'feiertag'];

function AbsenceSheet({ onClose }: { onClose: () => void }) {
  const { ev } = useData();
  const [kind, setKind] = useState<Kind | null>(null);
  const [picked, setHalf] = useState<Half | null>(null);
  const half = cleanHalf(kind, picked);
  const [many, setMany] = useState(false);
  const [count, setCount] = useState(2);
  const [start, setStart] = useState(ev.today);
  const [replace, setReplace] = useState(false);
  const tone = (k: Kind): Tone => (k === 'schlechtwetter' ? weatherTone(ev.target(ev.today)) : k);

  const steps = useMemo(
    () => (kind && start ? planAbsence(ev, many ? start : ev.today, many ? count : 1, kind, (d) => (d.net > 0 ? `${hm(d.net)} Std. ${statusLabel(d)}` : statusLabel(d)), half) : []),
    [ev, kind, half, many, count, start],
  );
  // „Heute“ meint nur heute: ohne Sollstunden gibt es nichts anzurechnen
  const plan = many ? steps : steps.filter((s) => s.date === ev.today);
  const conflicts = plan.filter((s) => s.action === 'conflict');
  const write = plan.filter((s) => s.action === 'set' || (s.action === 'conflict' && replace));

  const vacation = kind === 'urlaub' ? write.reduce((s, x) => s + (x.merge || half ? 0.5 : 1), 0) : 0;

  if (!kind) {
    return (
      <Sheet title="Abwesenheit" onClose={onClose}>
        <div class="kind-grid">
          {KINDS.map((k) => (
            <button type="button" key={k} class="tile" onClick={() => setKind(k)}>
              <KindSymbol tone={tone(k)} />
              <span>{KIND_LABEL[k]}</span>
            </button>
          ))}
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet
      title={KIND_LABEL[kind]}
      onClose={onClose}
      footer={
        <button
          type="button"
          class="btn primary"
          disabled={!write.length}
          onClick={async () => {
            if (await run(() => store.applyAbsence(plan, kind, replace, half))) {
              toast(`${kindLabel(kind, half)}: ${dayCount(write.length)} eingetragen`);
              onClose();
            }
          }}
        >
          {write.length ? `${dayCount(write.length)} eintragen` : 'Eintragen'}
        </button>
      }
    >
      <div class="duo">
        <button type="button" class="chip big-chip" aria-pressed={!many} onClick={() => setMany(false)}>Heute</button>
        <button type="button" class="chip big-chip" aria-pressed={many} onClick={() => setMany(true)}>Mehrere Tage</button>
      </div>
      <HalfPicker kind={kind} value={half} onChange={setHalf} />
      {many && (
        <div class="card soft">
          <Count label="Anzahl Arbeitstage" value={count} min={1} max={250} onChange={setCount} />
          <label class="field">Erster Tag<input type="date" value={start} onInput={(e) => e.currentTarget.value && setStart(e.currentTarget.value)} /></label>
        </div>
      )}
      {conflicts.length > 0 && (
        <Toggle
          label="Vorhandene Einträge ersetzen"
          hint={`${dayCount(conflicts.length)} schon belegt. Erfasste Arbeitszeiten bleiben immer erhalten.`}
          checked={replace}
          onChange={setReplace}
        />
      )}
      <h3>Betroffene Tage</h3>
      <ul class="plan">
        {plan.map((s) => (
          <li key={s.date} class={`plan-${s.action}`}>
            <span class="num-tab">{WEEKDAYS_SHORT[weekday(s.date)]} {deDate(s.date)}</span>
            <span>
              {s.action === 'set' && <><Icon name="check" size={18} /> {s.merge ? '½ Feiertag + ½ Urlaub' : half ? `${kindLabel(kind, half)} wird eingetragen` : 'wird eingetragen'}</>}
              {s.action === 'free' && 'frei, zählt nicht'}
              {s.action === 'holiday' && 'Feiertag, zählt nicht'}
              {s.action === 'conflict' && `${s.existing}, ${replace ? 'wird ersetzt' : 'bleibt'}`}
            </span>
          </li>
        ))}
      </ul>
      {vacation > 0 && vacation !== write.length && <p class="muted">Abgezogen werden {num(vacation)} Urlaubstage.</p>}
      {!many && plan[0]?.action === 'free' && <p class="muted">Heute sind keine Sollstunden eingestellt, deshalb wird nichts angerechnet.</p>}
    </Sheet>
  );
}
