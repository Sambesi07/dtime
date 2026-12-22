/** Stundennachweis als PDF, A4 hoch, vollständig auf dem Gerät erzeugt */
import { jsPDF } from 'jspdf';
import type { Totals } from '../core/calc';
import { dec, deDate, hm } from '../core/format';
import type { MonthReport, ReportRow } from '../core/report';
import { isoWeek, type ISODate } from '../core/time';

export interface PdfAssets {
  /** TrueType-Schriften als Base64 */
  regular: string;
  bold: string;
  logo: Uint8Array;
}

export interface PdfInput {
  mode: 'month' | 'year';
  title: string;
  from: ISODate;
  to: ISODate;
  person: string;
  /** nur bei mehreren Profilen */
  profile: string;
  created: ISODate;
  months: MonthReport[];
  totals: Totals;
  balance: number;
}

const W = 210;
const H = 297;
const M = 12;
const BOTTOM = H - 14;
const INK = '#111111';
const SOFT = '#5c5c5c';
const LINE = '#d5d5d5';
const GREEN = '#CEF82C';

interface Col {
  label: string;
  w: number;
  right?: boolean;
  bold?: boolean;
  get: (r: ReportRow) => string | string[];
}

const filled = (r: ReportRow) => r.day.sollCounted > 0 || r.day.entries.length > 0 || r.day.overtime !== 0;
const opt = (show: boolean, s: string) => (show ? s : '');

const DAY_COLS: Col[] = [
  { label: 'KW', w: 7, get: (r) => String(r.week) },
  { label: 'Datum', w: 17, get: (r) => deDate(r.date) },
  { label: 'Tag', w: 7, get: (r) => r.weekday },
  { label: 'Beginn', w: 11, right: true, get: (r) => r.begins },
  { label: 'Ende', w: 15, right: true, get: (r) => r.ends },
  { label: 'Pause', w: 10, right: true, get: (r) => opt(r.day.entries.length > 0, hm(r.day.pause)) },
  { label: 'Netto', w: 11, right: true, bold: true, get: (r) => opt(r.day.entries.length > 0, hm(r.day.net)) },
  { label: 'dez.', w: 10, right: true, get: (r) => opt(r.day.entries.length > 0, dec(r.day.net)) },
  { label: 'Soll', w: 10, right: true, get: (r) => opt(r.day.soll > 0, hm(r.day.soll)) },
  { label: 'Überst.', w: 12, right: true, bold: true, get: (r) => opt(filled(r), hm(r.day.overtime, true)) },
  { label: 'dez.', w: 11, right: true, get: (r) => opt(filled(r), dec(r.day.overtime)) },
  { label: 'Schl.w.', w: 11, right: true, get: (r) => opt(r.day.weather > 0, hm(r.day.weather)) },
  { label: 'dez.', w: 10, right: true, get: (r) => opt(r.day.weather > 0, dec(r.day.weather)) },
  { label: 'Tagesart', w: 21, get: (r) => r.type + (r.edited ? ' *' : '') },
  { label: 'Arbeitsort', w: 23, get: (r) => r.location },
];

const weeks = (from: ISODate, to: ISODate): string => {
  const a = isoWeek(from);
  const b = isoWeek(to);
  return a.year === b.year ? `KW ${a.week} bis ${b.week}` : `KW ${a.week}/${a.year} bis ${b.week}/${b.year}`;
};

export function buildPdf(o: PdfInput, assets: PdfAssets): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.addFileToVFS('R.ttf', assets.regular);
  doc.addFont('R.ttf', 'Barlow', 'normal');
  doc.addFileToVFS('B.ttf', assets.bold);
  doc.addFont('B.ttf', 'Barlow', 'bold');
  doc.setProperties({ title: `Stundennachweis ${o.title}`, author: o.person, creator: 'DTime' });
  doc.setLanguage('de-DE');

  let y = 0;
  const font = (size: number, style: 'normal' | 'bold' = 'normal', color = INK) => {
    doc.setFont('Barlow', style);
    doc.setFontSize(size);
    doc.setTextColor(color);
  };

  const header = () => {
    doc.addImage(assets.logo, 'PNG', M, 10, 34.5, 12, 'logo', 'FAST');
    font(17, 'bold');
    doc.text('Stundennachweis', W - M, 15.5, { align: 'right' });
    font(11, 'normal', SOFT);
    doc.text(o.title, W - M, 21.5, { align: 'right' });
    doc.setFillColor(GREEN);
    doc.rect(M, 25.5, W - 2 * M, 1.1, 'F');
    const info: [string, string][] = [
      ['Name', o.person || '–'],
      ['Zeitraum', `${deDate(o.from)} bis ${deDate(o.to)}`],
      ['Kalenderwochen', weeks(o.from, o.to)],
      ['Erstellt am', deDate(o.created)],
    ];
    if (o.profile) info.splice(1, 0, ['Job', o.profile]);
    const step = (W - 2 * M) / info.length;
    info.forEach(([k, v], i) => {
      font(7, 'normal', SOFT);
      doc.text(k, M + i * step, 31.5);
      font(9, 'bold');
      doc.text(doc.splitTextToSize(v, step - 3)[0] as string, M + i * step, 35.8);
    });
    y = 41;
  };
  const newPage = () => {
    doc.addPage();
    header();
  };

  const tableHead = (cols: { label: string; w: number; right?: boolean }[]) => {
    doc.setFillColor(INK);
    doc.rect(M, y, W - 2 * M, 5.4, 'F');
    font(7, 'bold', '#ffffff');
    let x = M;
    for (const c of cols) {
      doc.text(c.label, c.right ? x + c.w - 1.2 : x + 1.2, y + 3.7, { align: c.right ? 'right' : 'left' });
      x += c.w;
    }
    y += 5.4;
  };

  const dayTable = (m: MonthReport) => {
    tableHead(DAY_COLS);
    for (const r of m.rows) {
      font(7.4);
      const cells = DAY_COLS.map((c) => {
        const v = c.get(r);
        return Array.isArray(v) ? v : (doc.splitTextToSize(v, c.w - 1.6) as string[]);
      });
      const lines = Math.max(1, ...cells.map((c) => c.length));
      const h = 5 + (lines - 1) * 3;
      if (y + h > BOTTOM) {
        newPage();
        tableHead(DAY_COLS);
      }
      if (r.weekday === 'Sa' || r.weekday === 'So') {
        doc.setFillColor('#f2f2f2');
        doc.rect(M, y, W - 2 * M, h, 'F');
      }
      let x = M;
      DAY_COLS.forEach((c, i) => {
        font(7.4, c.bold ? 'bold' : 'normal', c.label === 'dez.' || r.day.status === 'fehlt' ? SOFT : INK);
        cells[i]!.forEach((t, k) => doc.text(t, c.right ? x + c.w - 1.2 : x + 1.2, y + 3.5 + k * 3, { align: c.right ? 'right' : 'left' }));
        x += c.w;
      });
      y += h;
      doc.setDrawColor(LINE);
      doc.setLineWidth(0.1);
      doc.line(M, y, W - M, y);
    }
  };

  const sums = (t: Totals, balance: number) => {
    const both = (m: number, sign = false) => `${hm(m, sign)} (${dec(m)})`;
    const items: [string, string][] = [
      ['Arbeitsstunden netto', both(t.net)],
      ['Soll (erfasste Tage)', both(t.soll)],
      ['Überstunden', both(t.overtime, true)],
      ['Schlechtwetterstunden', both(t.weather)],
      ['Angerechnete Zeit gesamt', both(t.credit)],
      ['Krankheitstage', String(t.krank)],
      ['Urlaubstage', String(t.urlaub)],
      ['Überstundenstand', both(balance, true)],
    ];
    const cw = (W - 2 * M) / 4;
    items.forEach(([k, v], i) => {
      const x = M + (i % 4) * cw;
      const yy = y + Math.floor(i / 4) * 11;
      doc.setFillColor('#f4f4f4');
      doc.roundedRect(x + (i % 4 ? 0.8 : 0), yy, cw - 0.8, 10, 1.2, 1.2, 'F');
      font(7, 'normal', SOFT);
      doc.text(k, x + 2.5, yy + 3.9);
      font(9.5, 'bold');
      doc.text(v, x + 2.5, yy + 8.1);
    });
    y += 23;
  };

  const signatures = () => {
    y += 13;
    const w = 80;
    doc.setDrawColor(INK);
    doc.setLineWidth(0.25);
    doc.line(M, y, M + w, y);
    doc.line(W - M - w, y, W - M, y);
    font(7.5, 'normal', SOFT);
    doc.text('Datum, Unterschrift Arbeitnehmer', M, y + 4);
    doc.text('Datum, Unterschrift Arbeitgeber', W - M - w, y + 4);
    y += 8;
  };
  /** Summen und Unterschriften bleiben zusammen auf einer Seite */
  const closing = (t: Totals, balance: number) => {
    y += 3;
    if (y + 46 > BOTTOM) newPage();
    sums(t, balance);
    signatures();
  };

  header();
  if (o.mode === 'month') {
    dayTable(o.months[0]!);
    closing(o.totals, o.balance);
  } else {
    const cols = [
      { label: 'Monat', w: 32 },
      { label: 'Arbeitstage', w: 18, right: true },
      { label: 'Arbeitsstunden', w: 28, right: true },
      { label: 'Soll', w: 27, right: true },
      { label: 'Überstunden', w: 27, right: true },
      { label: 'Schlechtwetter', w: 24, right: true },
      { label: 'Krank', w: 10, right: true },
      { label: 'Urlaub', w: 10, right: true },
      { label: 'Feiert.', w: 10, right: true },
    ];
    tableHead(cols);
    const both = (m: number, sign = false) => `${hm(m, sign)}  (${dec(m)})`;
    const row = (label: string, t: Totals, bold: boolean) => {
      const cells = [label, String(t.workDays), both(t.net), both(t.soll), both(t.overtime, true), both(t.weather), String(t.krank), String(t.urlaub), String(t.feiertag)];
      let x = M;
      if (bold) {
        doc.setFillColor('#ececec');
        doc.rect(M, y, W - 2 * M, 7, 'F');
      }
      cols.forEach((c, i) => {
        font(8.4, bold ? 'bold' : 'normal');
        doc.text(cells[i]!, c.right ? x + c.w - 1.2 : x + 1.2, y + 4.7, { align: c.right ? 'right' : 'left' });
        x += c.w;
      });
      y += 7;
      doc.setDrawColor(LINE);
      doc.setLineWidth(0.1);
      doc.line(M, y, W - M, y);
    };
    for (const m of o.months) row(m.title, m.totals, false);
    row('Summe', o.totals, true);
    closing(o.totals, o.balance);
    const hasContent = (m: MonthReport) => m.rows.some((r) => r.day.entries.length || r.day.kind || r.day.weather || r.day.timeOff);
    for (const m of o.months.filter(hasContent)) {
      newPage();
      font(12, 'bold');
      doc.text(m.title, M, y + 2);
      y += 5;
      dayTable(m);
      y += 3;
      if (y + 24 > BOTTOM) newPage();
      sums(m.totals, m.balance);
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    font(7, 'normal', SOFT);
    doc.text('* nachträglich bearbeitet     (+1) Ende am Folgetag     dez. = Stunden dezimal', M, H - 8);
    doc.text(`Seite ${i} von ${pages}`, W - M, H - 8, { align: 'right' });
  }
  return doc;
}
