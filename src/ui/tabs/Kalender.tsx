import { memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { DayResult } from '../../core/calc';
import { deDate, hm, monthName, nameKey, statusLabel, WEEKDAYS, WEEKDAYS_SHORT } from '../../core/format';
import { isFilled } from '../../core/report';
import { addMonths, eachDay, isoWeek, monthEnd, monthStart, weekday, type ISODate } from '../../core/time';
import { dayTones, Icon, KindSymbol } from '../icons';
import { Sheet, useData } from '../kit';
import { DaySheet } from './DaySheet';

const CHUNK = 6;

const Row = memo(function Row({ d, today, onOpen }: { d: DayResult; today: ISODate; onOpen: (date: ISODate) => void }) {
  const tones = dayTones(d, today);
  const label = statusLabel(d);
  const wd = weekday(d.date);
  return (
    <button
      type="button"
      class={`day tint-${tones[0]!.replace('half-', '')} ${d.half && d.status !== 'work' ? `halved-${d.half}` : ''} ${d.date === today ? 'today' : ''}`}
      data-date={d.date}
      aria-label={`${WEEKDAYS[wd]}, ${deDate(d.date)}${d.date === today ? ', heute' : ''}: ${label || 'kein Eintrag'}${d.net ? `, ${hm(d.net)} Stunden` : ''}`}
      onClick={() => onOpen(d.date)}
    >
      <span class="day-date">
        <strong class="num-tab">{Number(d.date.slice(8))}</strong>
        <small>{d.date === today ? 'Heute' : WEEKDAYS_SHORT[wd]}</small>
      </span>
      <span class="day-text">
        <span>{label.replace(/½ /g, '½\u00a0')}</span>
        {(d.locations.length > 0 || d.record?.note) && <small>{d.locations.join(', ') || d.record?.note}</small>}
      </span>
      {(d.net > 0 || d.weather > 0) && (
        <span class="day-hours num-tab">
          {d.net > 0 && <strong>{hm(d.net)}</strong>}
          {d.weather > 0 && <small>{hm(d.weather)} SW</small>}
        </span>
      )}
      <span class="day-syms">
        {tones.map((t) => <KindSymbol key={t} tone={t} />)}
        {d.edited && <Icon name="pencil" size={14} />}
      </span>
    </button>
  );
});

export function Kalender() {
  const { ev } = useData();
  const [range, setRange] = useState(() => ({ from: addMonths(ev.today, -CHUNK), to: addMonths(ev.today, CHUNK) }));
  const [open, setOpen] = useState<ISODate | null>(null);
  const [search, setSearch] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const height = useRef<number | null>(null);

  const months = useMemo(() => {
    const out: ISODate[] = [];
    for (let m = monthStart(range.from); m <= range.to; m = addMonths(m, 1)) out.push(m);
    return out;
  }, [range]);

  const toToday = (smooth: boolean) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-date="${ev.today}"]`);
    if (!el || !box.current) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight / 3, behavior: smooth && !calm ? 'smooth' : 'instant' });
  };
  useLayoutEffect(() => toToday(false), []);

  // Beim Nachladen nach oben bleibt der sichtbare Tag an seinem Platz
  useLayoutEffect(() => {
    if (height.current === null || !box.current) return;
    box.current.scrollTop += box.current.scrollHeight - height.current;
    height.current = null;
  }, [range.from]);

  useEffect(() => {
    const el = box.current!;
    const onScroll = () => {
      if (el.scrollTop < 900 && height.current === null) {
        height.current = el.scrollHeight;
        setRange((r) => ({ ...r, from: addMonths(r.from, -CHUNK) }));
      } else if (el.scrollHeight - el.scrollTop - el.clientHeight < 900) {
        setRange((r) => ({ ...r, to: addMonths(r.to, CHUNK) }));
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div class="cal">
      <div class="page-head">
        <h1>Kalender</h1>
        <button type="button" class="round" aria-label="Suchen und filtern" onClick={() => setSearch(true)}><Icon name="search" /></button>
        <button type="button" class="chip" onClick={() => toToday(true)}>Heute</button>
      </div>
      <div class="cal-list" ref={box}>
        {months.map((m) => (
          <section key={m} aria-label={monthName(m)}>
            <h2 class="cal-month">{monthName(m)}</h2>
            {eachDay(m, monthEnd(m)).map((date) => {
              const first = weekday(date) === 0 || date === m;
              return (
                <div key={date}>
                  {first && <div class="cal-week">KW {isoWeek(date).week}</div>}
                  <Row d={ev.day(date)} today={ev.today} onOpen={setOpen} />
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {search && <SearchSheet onClose={() => setSearch(false)} onOpen={setOpen} />}
      {open && <DaySheet key={open} date={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const FILTERS = [
  ['alle', 'Alle'],
  ['work', 'Arbeit'],
  ['schlechtwetter', 'Schlechtwetter'],
  ['krank', 'Krank'],
  ['urlaub', 'Urlaub'],
  ['feiertag', 'Feiertag'],
  ['ausgleich', 'Freizeitausgleich'],
  ['bearbeitet', 'Bearbeitet'],
  ['fehlt', 'Eintrag fehlt'],
] as const;
type Filter = (typeof FILTERS)[number][0];

const matches = (d: DayResult, f: Filter): boolean => {
  if (f === 'alle') return isFilled(d) || !!d.record?.note || !!d.record?.tags.length;
  if (f === 'work') return d.entries.length > 0;
  if (f === 'schlechtwetter') return d.weather > 0;
  if (f === 'ausgleich') return d.timeOff > 0;
  if (f === 'bearbeitet') return d.edited;
  if (f === 'fehlt') return d.missing;
  return d.kind === f || d.half === f;
};

function SearchSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (d: ISODate) => void }) {
  const { data, ev } = useData();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('alle');
  const [tag, setTag] = useState('');
  const mine = data.days.filter((d) => d.profileId === ev.profile.id);
  const tags = [...new Set(mine.flatMap((d) => d.tags))].sort((a, b) => a.localeCompare(b, 'de'));

  const hits = useMemo(() => {
    const last = mine.reduce((m, d) => (d.date > m ? d.date : m), ev.today);
    const first = mine.reduce((m, d) => (d.date < m ? d.date : m), ev.trackFrom);
    const q = nameKey(text);
    return ev
      .range(first, last)
      .filter((d) => matches(d, filter) && (!tag || d.record?.tags.includes(tag)))
      .filter((d) => !q || nameKey([d.locations.join(' '), d.record?.note, d.record?.tags.join(' '), deDate(d.date), statusLabel(d), monthName(d.date)].join(' ')).includes(q))
      .reverse();
  }, [ev, text, filter, tag]);
  const sum = hits.reduce((s, d) => s + d.net, 0);

  return (
    <Sheet title="Suchen und filtern" onClose={onClose}>
      <label class="field">Ort, Notiz, Schlagwort oder Datum<input type="search" value={text} autocomplete="off" enterKeyHint="search" onInput={(e) => setText(e.currentTarget.value)} /></label>
      <div class="chips scroll">
        {FILTERS.map(([v, l]) => <button type="button" key={v} class="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</button>)}
      </div>
      {tags.length > 0 && (
        <div class="chips scroll" role="group" aria-label="Schlagwörter">
          {tags.map((t) => <button type="button" key={t} class="chip" aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>#{t}</button>)}
        </div>
      )}
      <p class="muted" aria-live="polite">{hits.length} {hits.length === 1 ? 'Tag' : 'Tage'} gefunden, {hm(sum)} Std. Arbeit</p>
      {hits.length === 0 && <p>Kein Tag passt dazu. Ändere den Suchtext oder den Filter.</p>}
      <div class="hits">
        {hits.slice(0, 200).map((d) => (
          <div key={d.date}>
            <span class="hit-date num-tab">{deDate(d.date)}</span>
            <Row d={d} today={ev.today} onOpen={onOpen} />
          </div>
        ))}
      </div>
      {hits.length > 200 && <p class="muted">Angezeigt werden die neuesten 200 Tage.</p>}
    </Sheet>
  );
}
