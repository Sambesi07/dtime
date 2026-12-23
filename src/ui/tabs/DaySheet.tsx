import { useMemo, useState } from 'preact/hooks';
import { computeDay, workTarget } from '../../core/calc';
import { checkBlocks, parseTags, PROBLEM_TEXT, resolveBlock, toBlockDraft, type BlockDraft, type DayDraft, type DraftKind } from '../../core/draft';
import { deDate, hm, KIND_LABEL, kw, longDate, monthName } from '../../core/format';
import { addDays, berlin, clock, toUtc, type ISODate } from '../../core/time';
import { cleanHalf } from '../../core/types';
import * as store from '../../data/store';
import { Icon } from '../icons';
import { ask, Duration, HalfPicker, Minutes, Note, run, Segmented, Sheet, Toggle, useData } from '../kit';

const KINDS: [DraftKind, string][] = [
  [null, 'Arbeitstag'],
  ['krank', KIND_LABEL.krank],
  ['schlechtwetter', KIND_LABEL.schlechtwetter],
  ['urlaub', KIND_LABEL.urlaub],
  ['feiertag', KIND_LABEL.feiertag],
  ['ausgleich', 'Freizeitausgleich'],
];

const plus = (hhmm: string, min: number) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const t = Math.min(23 * 60 + 59, h * 60 + m + min);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export function DaySheet({ date, onClose }: { date: ISODate; onClose: () => void }) {
  const { data, ev } = useData();
  const d = ev.day(date);
  const initial = useMemo<DayDraft>(
    () => ({
      blocks: d.entries.map(toBlockDraft),
      kind: d.kind ?? (d.status === 'ausgleich' ? 'ausgleich' : null),
      half: d.half,
      weather: d.record?.weather ?? 'none',
      weatherMin: d.record?.weatherMin ?? 0,
      note: d.record?.note ?? '',
      tags: d.record?.tags ?? [],
    }),
    [],
  );
  const [draft, setDraft] = useState(initial);
  const [tagText, setTagText] = useState(initial.tags.join(', '));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<DayDraft>) => setDraft((x) => ({ ...x, ...p }));
  const setBlock = (key: string, p: Partial<BlockDraft>) => setDraft((x) => ({ ...x, blocks: x.blocks.map((b) => (b.key === key ? { ...b, ...p } : b)) }));

  const now = Date.now();
  const running = data.running?.profileId === ev.profile.id ? data.running : null;
  const others = [...store.neighbours(data, ev.profile.id, date), ...(running ? [{ start: running.start, end: running.stoppedAt ?? now }] : [])];
  const problems = checkBlocks(date, draft.blocks, others, now);
  const valid = problems.every((p) => !p);
  const kind = draft.kind === 'ausgleich' ? null : draft.kind;
  const half = cleanHalf(kind, draft.half);
  const canWeather = draft.kind === null || half === 'arbeit';
  const workSoll = workTarget(d.soll, kind, half);
  const result = computeDay({
    date,
    soll: d.soll,
    season: d.season,
    entries: draft.blocks.filter((b) => b.from && b.to).map((b) => resolveBlock(date, b)),
    record: { kind, half, weather: canWeather ? draft.weather : 'none', weatherMin: draft.weatherMin },
    timeOff: draft.kind === 'ausgleich' ? d.soll : initial.kind === 'ausgleich' ? 0 : d.timeOff,
    open: date >= ev.today,
  });
  const withTags = { ...draft, half, tags: parseTags(tagText) };
  const dirty = JSON.stringify(withTags) !== JSON.stringify(initial);
  const knownTags = [...new Set(data.days.filter((x) => x.profileId === ev.profile.id).flatMap((x) => x.tags))].filter((t) => !withTags.tags.includes(t)).slice(0, 12);

  const close = async () => {
    if (!dirty || (await ask({ title: 'Änderungen verwerfen?', text: `Deine Änderungen am ${deDate(date)} sind noch nicht gespeichert.`, yes: 'Verwerfen', no: 'Weiter bearbeiten', danger: true }))) onClose();
  };
  const save = async (next: DayDraft, done: string) => {
    setBusy(true);
    if (await run(() => store.saveDay(date, next), done)) onClose();
    setBusy(false);
  };
  const addBlock = () => {
    const last = draft.blocks.at(-1);
    const from = last ? last.to || '12:00' : '07:00';
    const pauseMin = last ? 0 : ev.profile.defaultPauseMin;
    let to = last ? plus(from, 60) : plus(from, (workSoll || 450) + pauseMin);
    // heute nicht über die aktuelle Uhrzeit hinaus vorschlagen
    if (date === ev.today && toUtc(date, to) > now && from < clock(now)) to = clock(now);
    set({
      blocks: [
        ...draft.blocks,
        { key: `neu-${Date.now()}`, entry: null, from, to, nextDay: false, pauseMin, location: last?.location ?? data.meta.currentLocation },
      ],
    });
  };
  const removeBlock = async (b: BlockDraft) => {
    if (b.entry && !(await ask({ title: 'Zeiteintrag löschen?', text: `${b.from} bis ${b.to} Uhr wird beim Speichern gelöscht.`, yes: 'Löschen', danger: true }))) return;
    setDraft((x) => ({ ...x, blocks: x.blocks.filter((y) => y.key !== b.key) }));
  };
  const clearDay = async () => {
    if (await ask({ title: 'Alle Einträge löschen?', text: `Zeiten, Tagesart und Notiz vom ${deDate(date)} werden gelöscht. Im Verlauf bleibt vermerkt, was gelöscht wurde.`, yes: 'Löschen', danger: true })) {
      await save({ blocks: [], kind: null, half: null, weather: 'none', weatherMin: 0, note: '', tags: [] }, 'Tag geleert');
    }
  };
  const history = [...(d.record?.history ?? [])].reverse();
  const hasData = d.entries.length > 0 || initial.kind !== null || initial.weather !== 'none' || !!initial.note || initial.tags.length > 0;

  return (
    <Sheet
      title={longDate(date)}
      sub={`${kw(date)}, Soll ${hm(d.soll)} Std.`}
      onClose={close}
      footer={<button type="button" class="btn primary" disabled={!valid || busy || !dirty} onClick={() => save(withTags, 'Tag gespeichert')}>Speichern</button>}
    >
      {d.running && <Note>Für diesen Tag läuft gerade eine Erfassung. Sie wird erst nach dem Stopp hier bearbeitbar.</Note>}

      <h3>Tagesart</h3>
      <div class="chips wrap" role="group" aria-label="Tagesart">
        {KINDS.map(([k, l]) => (
          <button type="button" key={l} class="chip" aria-pressed={draft.kind === k} disabled={k === 'ausgleich' && d.soll === 0} onClick={() => set({ kind: k })}>{l}</button>
        ))}
      </div>
      <HalfPicker kind={kind} value={half} onChange={(x) => set({ half: x })} />

      <h3>Arbeitszeiten</h3>
      {draft.blocks.map((b, i) => {
        const problem = problems[i];
        return (
          <fieldset class="card soft block" key={b.key}>
            <legend class="sr">Arbeitsblock {i + 1}</legend>
            <div class="duo">
              <label class="field">Beginn<input type="time" value={b.from} onInput={(e) => setBlock(b.key, { from: e.currentTarget.value })} /></label>
              <label class="field">Ende<input type="time" value={b.to} onInput={(e) => setBlock(b.key, { to: e.currentTarget.value })} /></label>
            </div>
            {(problem === 'reversed' || b.nextDay) && (
              <Toggle label="Ende am Folgetag" hint={deDate(addDays(date, 1))} checked={b.nextDay} onChange={(nextDay) => setBlock(b.key, { nextDay })} />
            )}
            {problem && <Note bad>{PROBLEM_TEXT[problem]}</Note>}
            <Minutes label="Pause" value={b.pauseMin} onChange={(pauseMin) => setBlock(b.key, { pauseMin })} />
            <label class="field">Arbeitsort<input type="text" list="orte" value={b.location} maxLength={120} autocomplete="off" onInput={(e) => setBlock(b.key, { location: e.currentTarget.value })} /></label>
            <button type="button" class="text-btn danger-text" onClick={() => removeBlock(b)}><Icon name="trash" size={18} /> Zeiteintrag löschen</button>
          </fieldset>
        );
      })}
      <datalist id="orte">{data.places.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      {date <= ev.today ? (
        <button type="button" class="btn" onClick={addBlock}><Icon name="plus" size={20} /> {draft.blocks.length ? 'Weiteren Block hinzufügen' : 'Zeiten nachtragen'}</button>
      ) : (
        <p class="muted">Arbeitszeiten lassen sich erst ab diesem Tag eintragen.</p>
      )}

      {canWeather && d.soll > 0 && (
        <>
          <h3>Schlechtwetter-Anteil</h3>
          <Segmented
            label="Schlechtwetter-Anteil"
            value={draft.weather}
            options={[['none', 'Keiner'], ['rest', 'Rest des Tages'], ['fixed', 'Dauer']]}
            onChange={(weather) => set({ weather })}
          />
          {draft.weather === 'fixed' && <Duration label="Dauer Schlechtwetter" value={draft.weatherMin} max={workSoll} onChange={(weatherMin) => set({ weatherMin })} />}
        </>
      )}

      <div class="preview" aria-live="polite">
        <div><span>Arbeitszeit</span><strong>{hm(result.net)}</strong></div>
        <div><span>Schlechtwetter</span><strong>{hm(result.weather)}</strong></div>
        <div><span>Überstunden</span><strong>{hm(result.overtime, true)}</strong></div>
      </div>
      {initial.kind !== 'ausgleich' && d.timeOff > 0 && draft.kind === null && <p class="muted">{hm(d.timeOff)} Std. sind an diesem Tag als Freizeit genommen.</p>}

      <label class="field">Notiz<textarea rows={2} maxLength={2000} value={draft.note} onInput={(e) => set({ note: e.currentTarget.value })} /></label>
      <label class="field">Schlagwörter, mit Komma getrennt<input type="text" value={tagText} maxLength={300} autocomplete="off" onInput={(e) => setTagText(e.currentTarget.value)} /></label>
      {knownTags.length > 0 && (
        <div class="chips wrap">
          {knownTags.map((t) => <button type="button" key={t} class="chip" onClick={() => setTagText([...withTags.tags, t].join(', '))}>#{t}</button>)}
        </div>
      )}

      {history.length > 0 && (
        <details class="history">
          <summary><Icon name="pencil" size={18} /> Bearbeitet, {history.length} {history.length === 1 ? 'Änderung' : 'Änderungen'}</summary>
          <ul>
            {history.map((c, i) => (
              <li key={i}>
                <strong>{c.field}</strong>
                <span>{c.old} → {c.new}</span>
                <small>{deDate(berlin(c.at).date)}, {clock(c.at)} Uhr</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {hasData && <button type="button" class="text-btn danger-text" onClick={clearDay}><Icon name="trash" size={18} /> Alle Einträge dieses Tages löschen</button>}
      <p class="sr">{monthName(date)}</p>
    </Sheet>
  );
}
