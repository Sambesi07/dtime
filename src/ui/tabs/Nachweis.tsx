import { useState } from 'preact/hooks';
import type { Totals } from '../../core/calc';
import { dec, deDate, deDateShort, hm, num } from '../../core/format';
import { fileSafe, monthReport, reportCsv, yearReport, type ReportRow } from '../../core/report';
import { addMonths, monthStart } from '../../core/time';
import { Icon } from '../icons';
import { Note, Pager, Segmented, toast, useData } from '../kit';
import { makeFile, ShareSheet, type Ready } from '../share';

const Sums = ({ t, balance }: { t: Totals; balance: number }) => {
  const rows: [string, string, string][] = [
    ['Arbeitsstunden netto', hm(t.net), dec(t.net)],
    ['Soll (erfasste Tage)', hm(t.soll), dec(t.soll)],
    ['Überstunden', hm(t.overtime, true), dec(t.overtime)],
    ['Schlechtwetterstunden', hm(t.weather), dec(t.weather)],
    ['Angerechnete Zeit gesamt', hm(t.credit), dec(t.credit)],
    ['Überstundenstand', hm(balance, true), dec(balance)],
  ];
  return (
    <section class="card sums" aria-label="Summen">
      <h2>Summen</h2>
      <table>
        <thead class="sr"><tr><th>Wert</th><th>Stunden</th><th>Dezimal</th></tr></thead>
        <tbody>
          {rows.map(([k, a, b]) => <tr key={k}><th scope="row">{k}</th><td class="num-tab"><strong>{a}</strong></td><td class="num-tab muted">{b}</td></tr>)}
          <tr><th scope="row">Krankheitstage</th><td><strong>{num(t.krank)}</strong></td><td /></tr>
          <tr><th scope="row">Urlaubstage</th><td><strong>{num(t.urlaub)}</strong></td><td /></tr>
        </tbody>
      </table>
    </section>
  );
};

const DayCard = ({ r }: { r: ReportRow }) => {
  const d = r.day;
  const worked = d.entries.length > 0;
  const quiet = !worked && !d.running && (d.status === 'frei' || d.status === 'offen');
  return (
    <li class={`proof ${quiet ? 'quiet' : ''} ${d.status === 'fehlt' ? 'gap' : ''}`}>
      <div class="proof-top">
        <strong class="num-tab">{r.weekday} {quiet ? deDateShort(r.date) : deDate(r.date)}</strong>
        <span>{r.type || 'Kein Eintrag'}</span>
        {worked && <span class="proof-net num-tab"><strong>{hm(d.net)}</strong> <small>{dec(d.net)}</small></span>}
      </div>
      {!quiet && d.status !== 'fehlt' && (
        <dl>
          {r.begins.length > 0 && <div class="wide"><dt>Beginn bis Ende</dt><dd class="num-tab">{r.begins.map((b, i) => <span key={b}>{b} bis {r.ends[i]}</span>)}</dd></div>}
          {worked && <div><dt>Pause</dt><dd class="num-tab">{hm(d.pause)}</dd></div>}
          <div><dt>Soll</dt><dd class="num-tab">{hm(d.soll)}</dd></div>
          <div><dt>Überstunden</dt><dd class="num-tab">{hm(d.overtime, true)} <small>{dec(d.overtime)}</small></dd></div>
          {d.weather > 0 && <div><dt>Schlechtwetter</dt><dd class="num-tab">{hm(d.weather)} <small>{dec(d.weather)}</small></dd></div>}
        </dl>
      )}
      {(r.location || r.edited) && (
        <p class="proof-foot">
          {r.location && <span><Icon name="pin" size={16} /> {r.location}</span>}
          {r.edited && <span><Icon name="pencil" size={16} /> bearbeitet</span>}
        </p>
      )}
    </li>
  );
};

export function Nachweis({ onSettings }: { onSettings: () => void }) {
  const { data, ev } = useData();
  const [mode, setMode] = useState<'monat' | 'jahr'>('monat');
  const [ref, setRef] = useState(monthStart(ev.today));
  const [ready, setReady] = useState<Ready | null>(null);
  const [busy, setBusy] = useState(false);
  const running = data.running?.profileId === ev.profile.id ? data.running : null;
  const year = ref.slice(0, 4);
  const month = mode === 'monat' ? monthReport(ev, ref, running) : null;
  const whole = mode === 'jahr' ? yearReport(ev, year, running) : null;
  const reports = month ? [month] : whole!.months;
  const sum = month ? month.totals : whole!.totals;
  const balance = month ? month.balance : whole!.balance;
  const title = month ? month.title : `Jahr ${year}`;
  const person = data.meta.personName;
  const base = ['DTime', 'Stundennachweis', month ? ref.slice(0, 7) : year, fileSafe(person)].filter(Boolean).join('_');

  const pdf = async () => {
    setBusy(true);
    try {
      const { pdfBlob } = await import('../../pdf/assets');
      const blob = await pdfBlob({
        mode: month ? 'month' : 'year',
        title,
        from: reports[0]!.from,
        to: reports.at(-1)!.to,
        person,
        profile: data.profiles.length > 1 ? ev.profile.name : '',
        created: ev.today,
        months: reports,
        totals: sum,
        balance,
      });
      setReady({ file: makeFile(blob, `${base}.pdf`, 'application/pdf'), title: 'PDF ist fertig' });
    } catch (e) {
      console.error(e);
      toast('Das PDF ließ sich nicht erstellen. Versuche es noch einmal.', true);
    }
    setBusy(false);
  };
  const csv = () => setReady({ file: makeFile(reportCsv(reports, person, sum), `${base}.csv`, 'text/csv'), title: 'CSV ist fertig' });

  return (
    <div class="page">
      <div class="page-head"><h1>Nachweis</h1></div>
      <Segmented label="Ansicht" value={mode} options={[['monat', 'Monat'], ['jahr', 'Jahr']]} onChange={setMode} />
      <Pager label={title} noun={month ? 'Monat' : 'Jahr'} onPrev={() => setRef(addMonths(ref, month ? -1 : -12))} onNext={() => setRef(addMonths(ref, month ? 1 : 12))} />
      <div class="duo">
        <button type="button" class="btn primary" disabled={busy} onClick={pdf}><Icon name="sheet" size={20} /> {busy ? 'Wird erstellt' : 'PDF'}</button>
        <button type="button" class="btn" onClick={csv}><Icon name="chart" size={20} /> CSV</button>
      </div>
      {!person && (
        <>
          <Note>Auf dem Nachweis fehlt noch dein Name.</Note>
          <button type="button" class="btn" onClick={onSettings}>Name eintragen</button>
        </>
      )}
      {month ? (
        <ul class="proofs">
          {month.rows.map((r) => (
            <>
              {(r.weekday === 'Mo' || r.date === month.from) && <li class="cal-week" key={`kw${r.date}`}>KW {r.week}</li>}
              <DayCard key={r.date} r={r} />
            </>
          ))}
        </ul>
      ) : (
        <ul class="proofs">
          {whole!.months.map((m) => (
            <li key={m.from}>
              <button type="button" class="card card-btn" onClick={() => { setRef(m.from); setMode('monat'); }}>
                <span><strong>{m.title}</strong><small>{m.totals.workDays} Arbeitstage, {num(m.totals.krank)} krank, {num(m.totals.urlaub)} Urlaub</small></span>
                <span class="month-num num-tab"><strong>{hm(m.totals.net)}</strong><small>{hm(m.totals.overtime, true)} Überst.</small></span>
                <Icon name="right" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sums t={sum} balance={balance} />
      {ready && <ShareSheet ready={ready} onClose={() => setReady(null)} />}
    </div>
  );
}
