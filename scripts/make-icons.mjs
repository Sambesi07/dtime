// Erzeugt alle Icon-Größen aus dem gelieferten Original (assets-src/icon-original.webp).
// Aufruf: npm run icons
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

mkdirSync('public/icons', { recursive: true });
const src = 'assets-src/icon-original.webp';
const out = [
  [1024, 'public/dtime-icon-1024.png'],
  [512, 'public/icons/icon-512.png'],
  [192, 'public/icons/icon-192.png'],
  [180, 'public/icons/apple-touch-icon.png'],
  [32, 'public/icons/favicon-32.png'],
];
await Promise.all(
  out.map(([size, file]) => sharp(src).resize(size, size, { kernel: 'lanczos3' }).flatten({ background: '#111111' }).png().toFile(file)),
);

// Logo mit Schriftzug für das PDF: unveränderter Ausschnitt aus dem gelieferten Bild
await sharp('assets-src/logo-original.webp')
  .extract({ left: 460, top: 226, width: 1184, height: 412 })
  .flatten({ background: '#ffffff' })
  .png({ palette: true, colours: 64 })
  .toFile('src/pdf/logo-print.png');
console.log('Icons erzeugt');
