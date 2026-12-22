/** Lädt Schriften und Logo aus dem Offline-Speicher der App */
import regularUrl from '../fonts/Barlow_400Regular.ttf?url';
import boldUrl from '../fonts/Barlow_600SemiBold.ttf?url';
import logoUrl from './logo-print.png?url';
import { buildPdf, type PdfInput } from './pdf';

const bytes = async (url: string): Promise<Uint8Array> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function pdfBlob(input: PdfInput): Promise<Blob> {
  const [regular, bold, logo] = await Promise.all([bytes(regularUrl), bytes(boldUrl), bytes(logoUrl)]);
  return buildPdf(input, { regular: base64(regular), bold: base64(bold), logo }).output('blob');
}
