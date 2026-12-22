// Kleiner Server, der dist/ wie GitHub Pages in einem Unterordner ausliefert.
// Aufruf: node scripts/serve.mjs [Port]   →   http://localhost:4173/dtime/
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const DIST = fileURLToPath(new URL('../dist', import.meta.url));

/** `patch(name, body)` erlaubt Tests, eine neue Version vorzutäuschen */
export function serve(port = 0, prefix = '/dtime/', patch = (_name, body) => body) {
  const sockets = new Set();
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith(prefix)) return void res.writeHead(404).end();
    const name = path.slice(prefix.length) || 'index.html';
    const file = normalize(join(DIST, name));
    if (!file.startsWith(DIST + sep)) return void res.writeHead(404).end();
    try {
      const body = patch(name, readFileSync(file));
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({
        port: server.address().port,
        url: `http://localhost:${server.address().port}${prefix}`,
        stop: () =>
          new Promise((r) => {
            server.close(() => r());
            for (const s of sockets) s.destroy();
          }),
      }),
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await serve(Number(process.argv[2] ?? 4173));
  console.log(`DTime läuft unter ${s.url}`);
}
