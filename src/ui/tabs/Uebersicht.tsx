import { useState } from 'preact/hooks';
import { totals } from '../../core/calc';
import { dayCount, deDate, deDateShort, hm, longDate, MONTHS, WEEKDAYS_SHORT } from '../../core/format';
import { addDays, addMonths, clock, isoWeek, monthEnd, monthStart, weekStart, yearEnd, yearStart, type ISODate } from '../../core/time';
import type { AdjustmentType } from '../../core/types';
import * as store from '../../data/store';
import { Icon } from '../icons';
import { ask, Dial, Duration, Pager, run, Segmented, Sheet, Stat, useData, useNow } from '../kit';
import { useLive } from './Erfassung';

export type Mode = 'woche' | 'monat' | 'jahr';

export function period(mode: Mode, ref: ISODate): { from: ISODate; to: ISODate; label: string } {
  if (mode === 'woche') {
    const from = weekStart(ref);
    return { from, to: addDays(from, 6), label: `KW ${isoWeek(from).week}, ${deDateShort(from)} bis ${deDate(addDays(from, 6))}` };
  }
  if (mode === 'monat') return { from: monthStart(ref), to: monthEnd(ref), label: `${MONTHS[Number(ref.slice(5, 7)) - 1]} ${ref.slice(0, 4)}` };
  return { from: yearStart(ref), to: yearEnd(ref), label: ref.slice(0, 4) };
}

export const shift = (mode: Mode, ref: ISODate, n: number): ISODate =>
  mode === 'woche' ? addDays(ref, 7 * n) : addMonths(ref, mode === 'monat' ? n : 12 * n);

export function Uebersicht() {
  const { data, ev } = useData();
  const now = useNow(data.running && data.running.stoppedAt === null ? 5000 : 30_000);
  const live = useLive(now);
  const [mode, setMode] = useState<Mode>('monat');
  const [ref, setRef] = useState(ev.today);
  const [account, setAccount] = useState(false);
  const { from, to, label } = period(mode, ref);
  const days = ev.range(from, to);
  const t = totals(days);
  const planned = totals(days.filter((d) => d.date > ev.today));
  const { running: r, day } = live;
  const first = day.entries[0]?.start ?? r?.start;
  const done = live.soll > 0 && live.ms >= live.soll * 60_000;

  const bars: Bar[] =
    mode === 'jahr'
      ? MONTHS.map((name, i) => {
          const m = totals(days.filter((d) => Number(d.date.slice(5, 7)) === i + 1));
          return { key: name, tick: name.slice(0, 1), name, work: m.net, weather: m.weather };
        })
      : days.map((d, i) => ({
          key: d.date,
          tick: mode === 'woche' ? WEEKDAYS_SHORT[i]! : [1, 5, 10, 15, 20, 25, 30].includes(i + 1) ? String(i + 1) : '',
          name: longDate(d.date),
          work: d.net,
          weather: d.weather,
        }));

  return (
    <div class="page">
      <div class="page-head"><h1>Übersicht</h1></div>
      <section class="hero" aria-label="Heutige Arbeitszeit">
        <Dial value={live.progress} live={!!r && r.stoppedAt === null} inner={86} label={`${Math.round(live.progress * 100)} Prozent des Tagessolls`}>
          <span class="muted">Heute gearbeitet</span>
          <strong class="huge num-tab">{hm(Math.floor(live.ms / 60_000))}</strong>
          <span class="muted">{live.holiday ? 'Feiertag' : live.soll > 0 ? `von ${hm(live.soll)} Std.` : 'kein Tagessoll'}</span>
        </Dial>
        <p class="hero-line">{first !== undefined ? <>Beginn <strong>{clock(first)}</strong></> : 'Heute noch nicht gestartet'}</p>
        {live.end && !done && <p class="hero-line">bis <strong>{clock(live.end.at)} Uhr</strong> (inkl. {live.end.pause} min Pause)</p>}
        {done && <p class="hero-line good"><Icon name="check" size={20} /> Tagessoll erreicht</p>}
        {!r && day.entries.length > 0 && !done && live.soll > 0 && <p class="hero-line">Noch {hm(live.soll - day.net)} Std. bis zum Tagessoll</p>}
      </section>

      <Segmented label="Zeitraum" value={mode} options={[['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr']]} onChange={setMode} />
      <Pager label={label} noun={mode === 'woche' ? 'Woche' : mode === 'monat' ? 'Monat' : 'Jahr'} onPrev={() => setRef(shift(mode, ref, -1))} onNext={() => setRef(shift(mode, ref, 1))} />

      <div class="stats">
        <Stat label="Arbeitsstunden" value={hm(t.net)} tone="strong" />
        <Stat label="Überstunden" value={hm(t.overtime, true)} tone="strong" />
        <Stat label="Krankheitstage" value={String(t.krank)} tone="strong" />
        <Stat label="Urlaubstage" value={String(t.urlaub)} sub={planned.urlaub ? `davon ${planned.urlaub} geplant` : undefined} tone="strong" />
      </div>
      {t.missing > 0 && <p class="muted missing-line"><Icon name="missing" size={18} /> {dayCount(t.missing)} ohne Eintrag. Fehlende Zeiten kannst du im Kalender nachtragen.</p>}

      <section class="card">
        <div class="card-head"><span>Schlechtwetterstunden</span><strong class="num-tab">{hm(t.weather)}</strong></div>
      </section>
      <section class="card">
        <h2>{mode === 'jahr' ? 'Stunden je Monat' : 'Stunden je Tag'}</h2>
        <Bars key={label} bars={bars} unit={mode === 'jahr' ? 'Monate' : 'Tage'} />
      </section>

      <button type="button" class="card card-btn" onClick={() => setAccount(true)}>
        <span><strong>Überstundenstand</strong><small>Ergänzen, auszahlen, Freizeit nehmen</small></span>
        <strong class="num-tab account-num">{hm(ev.balanceAt(ev.today), true)}</strong>
        <Icon name="right" size={20} />
      </button>
      {account && <AccountSheet onClose={() => setAccount(false)} />}
    </div>
  );
}

/* ---------- Balkendiagramm ---------- */

interface Bar {
  key: string;
  tick: string;
  name: string;
  work: number;
  weather: number;
}

const W = 340;
const H = 132;

function Bars({ bars, unit }: { bars: Bar[]; unit: string }) {
  const [pick, setPick] = useState<number | null>(null);
  const top = Math.max(60, ...bars.map((b) => b.work + b.weather));
  const steps = [60, 120, 240, 300, 600, 1200, 2400, 3000, 6000, 12000];
  const step = steps.find((s) => top / s <= 3) ?? 24000;
  const max = Math.ceil(top / step) * step;
  const left = 30;
  const slot = (W - left) / bars.length;
  const bw = Math.min(22, slot - 3);
  const y = (m: number) => H - (m / max) * (H - 8);
  const hasWeather = bars.some((b) => b.weather > 0);
  const p = pick === null ? null : bars[pick]!;
  const round = (x: number, yy: number, w: number, h: number) => {
    const r = Math.min(4, w / 2, h);
    return `M${x} ${yy + h}V${yy + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${yy + h}Z`;
  };
  return (
    <div class="bars">
      <p class="bars-read" aria-live="polite">
        {p ? <><strong>{p.name}</strong> {hm(p.work)} Arbeit{p.weather > 0 && `, ${hm(p.weather)} Schlechtwetter`}</> : <span class="muted">Tippe auf einen Balken, um die Zeiten zu sehen.</span>}
      </p>
      <svg viewBox={`0 0 ${W} ${H + 18}`} role="group" aria-label={`Arbeitsstunden, ${unit}`}>
        {Array.from({ length: max / step }, (_, i) => (i + 1) * step).map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} class="grid" />
            <text x={left - 6} y={y(v) + 3.5} text-anchor="end">{v / 60}</text>
          </g>
        ))}
        <line x1={left} x2={W} y1={H} y2={H} class="axis" />
        {bars.map((b, i) => {
          const x = left + i * slot + (slot - bw) / 2;
          const hw = H - y(b.work);
          const hs = H - y(b.weather);
          const gap = hw > 0 && hs > 0 ? 2 : 0;
          return (
            <g key={b.key} class={pick !== null && pick !== i ? 'dim' : ''}>
              {hw > 0 && (gap ? <rect x={x} y={H - hw} width={bw} height={hw} class="bar-work" /> : <path d={round(x, H - hw, bw, hw)} class="bar-work" />)}
              {hs > 0 && <path d={round(x, H - hw - hs, bw, Math.max(1, hs - gap))} class="bar-weather" />}
              {b.tick && <text x={x + bw / 2} y={H + 14} text-anchor="middle">{b.tick}</text>}
              <rect
                x={left + i * slot}
                y={0}
                width={slot}
                height={H + 18}
                class="hit"
                role="button"
                tabIndex={0}
                aria-label={`${b.name}: ${hm(b.work)} Stunden Arbeit, ${hm(b.weather)} Schlechtwetter`}
                onClick={() => setPick(pick === i ? null : i)}
                onMouseEnter={() => matchMedia('(hover: hover)').matches && setPick(i)}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setPick(i)}
              />
            </g>
          );
        })}
      </svg>
      {hasWeather && <p class="legend"><i class="key key-work" /> Arbeit <i class="key key-weather" /> Schlechtwetter</p>}
    </div>
  );
}

/* ---------- Überstundenkonto ---------- */

const TYPES: [AdjustmentType, string][] = [
  ['ergaenzt', 'Ergänzen'],
  ['ausbezahlt', 'Ausbezahlt'],
  ['freizeit', 'Freizeit'],
];
const TYPE_TEXT: Record<AdjustmentType, string> = { ergaenzt: 'Ergänzt', ausbezahlt: 'Ausbezahlt', freizeit: 'Als Freizeit genommen' };

export function AccountSheet({ onClose }: { onClose: () => void }) {
  const { ev } = useData();
  const [type, setType] = useState<AdjustmentType>('ergaenzt');
  const [minutes, setMinutes] = useState(60);
  const [date, setDate] = useState(ev.today);
  const [note, setNote] = useState('');
  const [start, setStart] = useState(ev.profile.startBalanceMin);
  return (
    <Sheet title="Überstundenstand" sub={`Heute: ${hm(ev.balanceAt(ev.today), true)} Std.`} onClose={onClose}>
      <h3>Neue Buchung</h3>
      <Segmented label="Art der Buchung" value={type} options={TYPES} onChange={setType} />
      <Duration label="Dauer in Stunden" value={minutes} onChange={setMinutes} />
      <label class="field">Datum<input type="date" value={date} onInput={(e) => e.currentTarget.value && setDate(e.currentTarget.value)} /></label>
      <label class="field">Notiz<input type="text" value={note} maxLength={300} autocomplete="off" onInput={(e) => setNote(e.currentTarget.value)} /></label>
      {type === 'freizeit' && <p class="muted">Die Stunden gehen vom Stand ab. Der Tag selbst bekommt keine Minusstunden.</p>}
      <button
        type="button"
        class="btn primary"
        disabled={minutes <= 0}
        onClick={async () => {
          if (await run(() => store.addAdjustment({ type, minutes, date, note }), 'Buchung gespeichert')) setNote('');
        }}
      >
        Buchung speichern
      </button>

      <h3>Buchungen</h3>
      {ev.adjustments.length === 0 && <p class="muted">Noch keine Buchungen.</p>}
      <ul class="ledger">
        {[...ev.adjustments].reverse().map((a) => (
          <li key={a.id}>
            <span>
              <strong>{TYPE_TEXT[a.type]}</strong>
              <small>{deDate(a.date)}{a.note && `, ${a.note}`}</small>
              <small>Stand danach: {a.date > ev.today ? 'noch offen' : hm(ev.balanceAt(a.date), true)}</small>
            </span>
            <strong class="num-tab">{hm(a.type === 'ergaenzt' ? a.minutes : -a.minutes, true)}</strong>
            <button
              type="button"
              class="round"
              aria-label={`${TYPE_TEXT[a.type]} vom ${deDate(a.date)} löschen`}
              onClick={async () => {
                if (await ask({ title: 'Buchung löschen?', text: `${TYPE_TEXT[a.type]}, ${hm(a.minutes)} Std. vom ${deDate(a.date)}`, yes: 'Löschen', danger: true })) await run(() => store.deleteAdjustment(a.id), 'Buchung gelöscht');
              }}
            >
              <Icon name="trash" size={20} />
            </button>
          </li>
        ))}
      </ul>

      <h3>Anfangswert</h3>
      <p class="muted">Überstunden, die du vor der Nutzung von DTime schon hattest.</p>
      <Duration label="Anfangswert in Stunden" hideLabel value={start} min={-1e6} signed onChange={setStart} />
      <button type="button" class="btn" disabled={start === ev.profile.startBalanceMin} onClick={() => run(() => store.saveProfile(ev.profile.id, { startBalanceMin: start }), 'Anfangswert gespeichert')}>Anfangswert speichern</button>
    </Sheet>
  );
}
