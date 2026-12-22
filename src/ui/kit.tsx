/** Gemeinsame Bausteine: Sheets, Felder, Meldungen, Fortschrittsring */
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { evaluate, type Evaluation } from '../core/calc';
import { hm, parseDuration } from '../core/format';
import { dateOf } from '../core/time';
import { UserError, type AppData } from '../core/types';
import { Icon, type IconName } from './icons';

/* ---------- Daten ---------- */

export interface Ctx {
  data: AppData;
  ev: Evaluation;
}
export const DataContext = createContext<Ctx>(null as unknown as Ctx);
export const useData = (): Ctx => useContext(DataContext);

export function useEvaluation(data: AppData | null, now: number): Evaluation | null {
  const today = dateOf(now);
  return useMemo(() => data && evaluate(data, data.meta.activeProfileId, today), [data, today]);
}

/** Aktuelle Zeit nur zur Anzeige. Springt sofort nach, wenn die App wieder sichtbar wird. */
export function useNow(interval: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNow(Date.now());
    };
    tick();
    const t = setInterval(tick, interval);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
      window.removeEventListener('focus', tick);
    };
  }, [interval]);
  return now;
}

/* ---------- Meldungen ---------- */

interface ToastMsg {
  id: number;
  text: string;
  bad: boolean;
}
let showToast: (m: ToastMsg) => void = () => {};
export const toast = (text: string, bad = false): void => showToast({ id: Date.now() + Math.random(), text, bad });

export function errorText(e: unknown): string {
  if (e instanceof UserError) return e.message;
  console.error(e);
  if ((e as Error)?.name === 'QuotaExceededError') return 'Der Speicher des Geräts ist voll. Es wurde nichts gespeichert.';
  return 'Speichern hat nicht geklappt. Es wurde nichts geändert. Versuche es noch einmal.';
}

/** Führt eine Aktion aus und meldet Erfolg erst nach dem Speichern */
export async function run(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
  try {
    await fn();
    if (done) toast(done);
    return true;
  } catch (e) {
    toast(errorText(e), true);
    return false;
  }
}

export function Toaster() {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    showToast = setMsg;
  }, []);
  useEffect(() => {
    if (!msg) return;
    // als Popover liegt die Meldung auch über geöffneten Fenstern
    const el = ref.current;
    try {
      if (el?.matches(':popover-open')) el.hidePopover();
      el?.showPopover?.();
    } catch {
      /* ohne Popover bleibt die Meldung normal sichtbar */
    }
    const t = setTimeout(() => setMsg(null), msg.bad ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return (
    <div ref={ref} popover="manual" class={`toast ${msg ? 'show' : ''} ${msg?.bad ? 'bad' : ''}`} role={msg?.bad ? 'alert' : 'status'}>
      {msg && <><Icon name={msg.bad ? 'warn' : 'check'} size={20} /><span>{msg.text}</span></>}
    </div>
  );
}

/* ---------- Sheets ---------- */

let openSheets = 0;
const sheetListeners = new Set<() => void>();
const changeSheets = (n: number) => {
  openSheets += n;
  for (const fn of sheetListeners) fn();
};
export function useSheetOpen(): boolean {
  const [open, setOpen] = useState(openSheets > 0);
  useEffect(() => {
    const fn = () => setOpen(openSheets > 0);
    fn();
    sheetListeners.add(fn);
    return () => void sheetListeners.delete(fn);
  }, []);
  return open;
}

export function Sheet(p: {
  title: string;
  sub?: string;
  /** ohne onClose lässt sich das Fenster nicht wegwischen */
  onClose?: () => void;
  footer?: ComponentChildren;
  children: ComponentChildren;
  role?: 'alertdialog';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(p.onClose);
  close.current = p.onClose;
  useEffect(() => {
    const d = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    d.showModal();
    changeSheets(1);
    const cancel = (e: Event) => {
      e.preventDefault();
      close.current?.();
    };
    d.addEventListener('cancel', cancel);
    return () => {
      d.removeEventListener('cancel', cancel);
      if (d.open) d.close();
      changeSheets(-1);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} class="sheet" role={p.role} aria-labelledby={titleId} onClick={(e) => e.target === ref.current && close.current?.()}>
      <div class="sheet-box">
        <header class="sheet-head">
          <div>
            <h2 id={titleId} tabIndex={-1} autofocus>{p.title}</h2>
            {p.sub && <p class="muted">{p.sub}</p>}
          </div>
          {p.onClose && (
            <button type="button" class="round" aria-label="Schließen" onClick={() => close.current?.()}>
              <Icon name="close" />
            </button>
          )}
        </header>
        <div class="sheet-body">{p.children}</div>
        {p.footer && <footer class="sheet-foot">{p.footer}</footer>}
      </div>
    </dialog>
  );
}

interface Question {
  title: string;
  text: string;
  yes: string;
  no?: string;
  danger?: boolean;
}
let askFn: (q: Question) => Promise<boolean> = async () => false;
export const ask = (q: Question): Promise<boolean> => askFn(q);

export function Asker() {
  const [q, setQ] = useState<(Question & { answer: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    askFn = (question) => new Promise((resolve) => setQ({ ...question, answer: resolve }));
  }, []);
  if (!q) return null;
  const end = (v: boolean) => {
    setQ(null);
    q.answer(v);
  };
  return (
    <Sheet
      key={q.title}
      role="alertdialog"
      title={q.title}
      onClose={() => end(false)}
      footer={
        <>
          <button type="button" class={`btn ${q.danger ? 'danger' : 'primary'}`} onClick={() => end(true)}>{q.yes}</button>
          <button type="button" class="btn" onClick={() => end(false)}>{q.no ?? 'Abbrechen'}</button>
        </>
      }
    >
      <p>{q.text}</p>
    </Sheet>
  );
}

/* ---------- Felder ---------- */

interface NumProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step: number;
  min?: number;
  max?: number;
  format: (v: number) => string;
  parse: (s: string) => number | null;
  mode?: 'decimal' | 'numeric';
  signed?: boolean;
  hideLabel?: boolean;
}

/** Zahl mit großen Minus- und Plustasten, der Wert lässt sich auch eintippen */
export function NumField({ label, value, onChange, step, min = 0, max = 1e6, format, parse, mode = 'decimal', signed, hideLabel }: NumProps) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const set = (v: number) => {
    setText(null);
    onChange(Math.min(max, Math.max(min, v)));
  };
  const input = (s: string) => {
    setText(s);
    const v = parse(s);
    if (v !== null && v >= min && v <= max) onChange(v);
  };
  return (
    <div class="num">
      <label for={id} class={hideLabel ? 'sr' : ''}>{label}</label>
      <div class="num-row">
        {signed && <button type="button" class="round" aria-label={`${label}: Vorzeichen wechseln`} onClick={() => set(-value)}>±</button>}
        <button type="button" class="round" aria-label={`${label} verringern`} disabled={value <= min} onClick={() => set(value % step ? Math.floor(value / step) * step : value - step)}>
          <Icon name="minus" />
        </button>
        <input
          id={id}
          type="text"
          inputMode={mode}
          autocomplete="off"
          value={text ?? format(value)}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => input(e.currentTarget.value)}
          onBlur={() => setText(null)}
        />
        <button type="button" class="round" aria-label={`${label} erhöhen`} disabled={value >= max} onClick={() => set(value % step ? Math.ceil(value / step) * step : value + step)}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

type Simple = Pick<NumProps, 'label' | 'value' | 'onChange' | 'min' | 'max' | 'signed' | 'hideLabel'> & { step?: number };

/** Dauer in Stunden, versteht 7:30 und 7,5 */
export const Duration = (p: Simple) => <NumField step={15} {...p} format={(v) => hm(v)} parse={parseDuration} />;

const integer = (s: string): number | null => {
  const m = /^\s*(\d{1,4})/.exec(s);
  return m ? Number(m[1]) : null;
};
export const Minutes = (p: Simple) => <NumField step={5} max={600} {...p} mode="numeric" format={(v) => `${v} min`} parse={integer} />;
export const Count = (p: Simple) => <NumField step={1} {...p} mode="numeric" format={String} parse={integer} />;

export function Segmented<T extends string>(p: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="segmented" role="group" aria-label={p.label}>
      {p.options.map(([v, text]) => (
        <button type="button" key={v} aria-pressed={v === p.value} onClick={() => p.onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export function Toggle(p: { label: string; hint?: string; icon?: IconName; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class={`toggle ${p.checked ? 'on' : ''}`}>
      {p.icon && <Icon name={p.icon} />}
      <span class="toggle-text">
        {p.label}
        {p.hint && <small>{p.hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={p.checked} onChange={(e) => p.onChange(e.currentTarget.checked)} />
      <span class="knob" aria-hidden="true" />
    </label>
  );
}

export const Note = ({ bad, children }: { bad?: boolean; children: ComponentChildren }) => (
  <p class={`note ${bad ? 'bad' : ''}`} role={bad ? 'alert' : undefined}>
    <Icon name="warn" size={20} />
    <span>{children}</span>
  </p>
);

export const Stat = ({ label, value, sub, tone }: { label: string; value: string; sub?: string | undefined; tone?: string }) => (
  <div class={`stat ${tone ?? ''}`}>
    <span class="stat-label">{label}</span>
    <strong>{value}</strong>
    {sub && <span class="muted">{sub}</span>}
  </div>
);

export function Pager(p: { label: string; onPrev: () => void; onNext: () => void; noun: string }) {
  return (
    <div class="pager">
      <button type="button" class="round" aria-label={`${p.noun} zurück`} onClick={p.onPrev}><Icon name="left" /></button>
      <strong aria-live="polite">{p.label}</strong>
      <button type="button" class="round" aria-label={`${p.noun} vor`} onClick={p.onNext}><Icon name="right" /></button>
    </div>
  );
}

/* ---------- Fortschrittsring aus den Segmenten des Logos ---------- */

const SEGMENTS = 20;
const PITCH = 360 / SEGMENTS;
const WIDTH = (PITCH * 2) / 3;

function wedge(from: number, to: number, r: number, R: number): string {
  const p = (rad: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(rad * Math.sin(a)).toFixed(2)} ${(-rad * Math.cos(a)).toFixed(2)}`;
  };
  return `M${p(R, from)}A${R} ${R} 0 0 1 ${p(R, to)}L${p(r, to)}A${r} ${r} 0 0 0 ${p(r, from)}Z`;
}

export function Dial({ value, live, inner = 82, label, children }: { value: number; live?: boolean; inner?: number; label: string; children: ComponentChildren }) {
  const filled = Math.max(0, Math.min(1, value)) * SEGMENTS;
  const active = Math.min(SEGMENTS - 1, Math.floor(filled));
  return (
    <div class="dial">
      <svg viewBox="-100 -100 200 200" role="img" aria-label={label}>
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const from = i * PITCH + (PITCH - WIDTH) / 2;
          const part = Math.max(0, Math.min(1, filled - i));
          return (
            <g key={i}>
              <path class={`seg ${live && i === active ? 'seg-live' : ''}`} d={wedge(from, from + WIDTH, inner, 100)} />
              {part > 0 && <path class="seg-on" d={wedge(from, from + WIDTH * part, inner, 100)} />}
            </g>
          );
        })}
      </svg>
      <div class="dial-center">{children}</div>
    </div>
  );
}
