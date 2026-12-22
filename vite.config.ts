import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import preact from '@preact/preset-vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

/** Schreibt sw.js mit der Liste aller fertigen Dateien. Jede Änderung ergibt eine neue Version. */
function serviceWorker(): Plugin {
  let out = '';
  return {
    name: 'dtime-service-worker',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => relative(out, join(f.parentPath, f.name)).replace(/\\/g, '/'))
        .filter((f) => f !== 'sw.js' && f !== '.nojekyll')
        .sort();
      const template = readFileSync(join(root, 'src/sw.template.js'), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      writeFileSync(
        join(out, 'sw.js'),
        template.replace('__VERSION__', `${version}-${hash.digest('hex').slice(0, 10)}`).replace('__FILES__', JSON.stringify(files)),
      );
    },
  };
}

export default defineConfig({
  root,
  // relative Pfade: funktioniert in jedem Unterordner von GitHub Pages
  base: './',
  plugins: [preact(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: {
      // Von jsPDF nur für HTML- und SVG-Import gebraucht, hier ungenutzt
      html2canvas: join(root, 'src/pdf/unused.ts'),
      dompurify: join(root, 'src/pdf/unused.ts'),
      canvg: join(root, 'src/pdf/unused.ts'),
    },
  },
  build: { target: 'safari16.4', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 20_000 },
});
