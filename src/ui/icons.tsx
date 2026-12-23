import type { ComponentChildren } from 'preact';
import type { DayResult } from '../core/calc';
import { isWeekend } from '../core/calc';
import { MARK_BODY, MARK_TRANSFORM, MARK_WEDGE, WORDMARK } from './logo-paths';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2.2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

const PATHS = {
  play: <path d="M8 5.2v13.6a.9.9 0 0 0 1.4.75l10-6.8a.9.9 0 0 0 0-1.5l-10-6.8A.9.9 0 0 0 8 5.2Z" fill="currentColor" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.8" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" {...stroke} stroke-width="3.4" />,
  timer: <path d="M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 2M9.5 2h5" {...stroke} />,
  calendar: <path d="M4 9h16M8 3v4M16 3v4M5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.500v-12A1.500 1.500 0 0 1 5.500 5Z" {...stroke} />,
  chart: <path d="M5 20v-7M12 20V4M19 20v-11" {...stroke} stroke-width="3" />,
  sheet: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5ZM14 3v5h5M9 13h6M9 17h6" {...stroke} />,
  gear: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z" {...stroke} />,
  pin: <path d="M12 21s7-6 7-11.500A7 7 0 0 0 5 9.500C5 15 12 21 12 21ZM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z" {...stroke} />,
  away: <path d="M4 9h16M8 3v4M16 3v4M9.500 12.500l5 5M14.500 12.500l-5 5M5.500 5h13A1.500 1.500 0 0 1 20 6.500v12a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18.500v-12A1.500 1.500 0 0 1 5.500 5Z" {...stroke} />,
  close: <path d="M6 6l12 12M18 6 6 18" {...stroke} />,
  left: <path d="m14.500 5-7 7 7 7" {...stroke} />,
  right: <path d="m9.500 5 7 7-7 7" {...stroke} />,
  plus: <path d="M12 5v14M5 12h14" {...stroke} />,
  minus: <path d="M5 12h14" {...stroke} />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4.500 4.500" {...stroke} />,
  trash: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5" {...stroke} />,
  pencil: <path d="M4 20l1-4L16.500 4.500a1.500 1.500 0 0 1 2.100 0l.9.9a1.500 1.500 0 0 1 0 2.100L8 19l-4 1Z" {...stroke} />,
  share: <path d="M12 15V3M8 6.500 12 3l4 3.500M7 10H6a1.500 1.500 0 0 0-1.500 1.500v8A1.500 1.500 0 0 0 6 21h12a1.500 1.500 0 0 0 1.500-1.500v-8A1.500 1.500 0 0 0 18 10h-1" {...stroke} />,
  warn: <path d="M12 4 2.500 20h19L12 4ZM12 10v4.500M12 17.300v.1" {...stroke} />,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" {...stroke} stroke-width="3" />,
  cross: <path d="M12 5.500v13M5.500 12h13" {...stroke} stroke-width="5" stroke-linecap="butt" />,
  rain: <path d="M7.500 14.500a4 4 0 0 1-.3-8A5 5 0 0 1 16.700 7.500a3.500 3.500 0 0 1 .3 7M8.500 17.500 7.500 20M12.500 16.500 11 20.500M16.500 17.500l-1 2.500" {...stroke} />,
  snow: <path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500 12 7l2.500-2.500M9.500 19.500 12 17l2.500 2.500" {...stroke} stroke-width="2" />,
  free: <path d="M4 12a8 8 0 1 0 2.500-5.800M4 4v4h4M12 8v4.500l3 1.800" {...stroke} />,
  missing: <path d="M12 6v7.500M12 17.500v.2" {...stroke} stroke-width="3" />,
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
  <svg class="icon" viewBox="0 0 24 24" style={{ width: `${size / 16}em`, height: `${size / 16}em` }} aria-hidden="true">
    {PATHS[name]}
  </svg>
);

export const Logo = () => (
  <svg class="logo" viewBox="464 233 1175 400" role="img" aria-label="DTime">
    <g transform={MARK_TRANSFORM}>
      <path fill="#fff" d={MARK_BODY} />
      <path fill="#cef82c" d={MARK_WEDGE} />
    </g>
    <path fill="#fff" fill-rule="evenodd" d={WORDMARK} />
  </svg>
);

const Tile = ({ tone, children }: { tone: string; children: ComponentChildren }) => <span class={`sym sym-${tone}`}>{children}</span>;

export type Tone = 'work' | 'krank' | 'rain' | 'snow' | 'urlaub' | 'feiertag' | 'ausgleich' | 'free' | 'missing' | 'plain' | 'half-urlaub' | 'half-feiertag';

export const weatherTone = (d: Pick<DayResult, 'season'>): Tone => (d.season === 'winter' ? 'snow' : 'rain');

export const KindSymbol = ({ tone }: { tone: Tone }) => {
  switch (tone) {
    case 'work':
      return <Tile tone="work"><Icon name="check" /></Tile>;
    case 'free':
      return <Tile tone="free"><Icon name="check" /></Tile>;
    case 'krank':
      return <Tile tone="krank"><Icon name="cross" /></Tile>;
    case 'rain':
      return <Tile tone="rain"><Icon name="rain" /></Tile>;
    case 'snow':
      return <Tile tone="snow"><Icon name="snow" /></Tile>;
    case 'urlaub':
      return <Tile tone="urlaub"><b aria-hidden="true">U</b></Tile>;
    case 'feiertag':
      return <Tile tone="feiertag"><b aria-hidden="true">F</b></Tile>;
    case 'half-urlaub':
      return <Tile tone="urlaub half"><b aria-hidden="true"><small>½</small>U</b></Tile>;
    case 'half-feiertag':
      return <Tile tone="feiertag half"><b aria-hidden="true"><small>½</small>F</b></Tile>;
    case 'ausgleich':
      return <Tile tone="ausgleich"><Icon name="free" /></Tile>;
    case 'missing':
      return <Tile tone="missing"><Icon name="missing" /></Tile>;
    default:
      return <Tile tone="plain">{null}</Tile>;
  }
};

/** Symbole eines Tages, das erste bestimmt die Zeilenfarbe */
export function dayTones(d: DayResult, today: string): Tone[] {
  const kindTone = (k: DayResult['kind']): Tone => (k === 'schlechtwetter' ? weatherTone(d) : (k as Tone));
  if (d.half) {
    const out: Tone[] = d.status === 'work' ? ['work'] : [];
    out.push(d.kind === 'urlaub' ? 'half-urlaub' : 'half-feiertag');
    if (d.half === 'urlaub') out.push('half-urlaub');
    if (d.weather > 0) out.push(weatherTone(d));
    else if (d.timeOff > 0) out.push('ausgleich');
    if (d.missing) out.push('missing');
    return out;
  }
  switch (d.status) {
    case 'work': {
      const out: Tone[] = ['work'];
      if (d.kind) out.push(kindTone(d.kind));
      else if (d.weather > 0) out.push(weatherTone(d));
      else if (d.timeOff > 0) out.push('ausgleich');
      return out;
    }
    case 'krank':
    case 'urlaub':
    case 'feiertag':
      return [d.status];
    case 'schlechtwetter':
      return [weatherTone(d)];
    case 'ausgleich':
      return ['ausgleich'];
    case 'fehlt':
      return ['missing'];
    case 'frei':
      return [d.date < today && isWeekend(d.date) ? 'free' : 'plain'];
    default:
      return ['plain'];
  }
}
