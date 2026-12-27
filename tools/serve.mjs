// Local static server for app/ (127.0.0.1 only). Not for production.
// Run: node tools/serve.mjs [port]   → http://localhost:8787/
// Roughly mirrors app/_headers (no-cache for sw.js, index.html, data/*) and Cloudflare Pages pretty URLs.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.map': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg',
};

// overrides (tests only): Map of path → content served instead of the file, e.g. a newer /sw.js
export function startServer(port = PORT, { quiet = false, overrides = new Map(), onRequest = null } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      let p = decodeURIComponent(u.pathname);
      onRequest?.(p);
      // Mimic Cloudflare Pages "pretty URLs": /index.html → 308 /, /x.html → 308 /x (the SW must cope with this).
      if (p.endsWith('.html')) {
        const target = p.endsWith('/index.html') ? p.slice(0, -'index.html'.length) : p.slice(0, -'.html'.length);
        res.writeHead(308, { Location: target + u.search }).end();
        return;
      }
      if (overrides.has(p)) {
        res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(overrides.get(p));
        return;
      }
      if (p.endsWith('/')) p += 'index.html';
      else if (!extname(p)) p += '.html'; // /diag → diag.html
      const file = normalize(join(ROOT, p));
      if (!file.startsWith(ROOT + sep) && file !== ROOT) { res.writeHead(403).end(); return; }
      const st = await stat(file).catch(() => null);
      if (!st || !st.isFile() || p.includes('/_headers')) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return; }
      const noCache = /\/(sw\.js|index\.html)$/.test(p) || p.startsWith('/data/');
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
        'Cache-Control': noCache ? 'no-cache' : 'max-age=0, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : await readFile(file));
      if (!quiet) console.log(req.method, p);
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    if (!quiet) console.log(`Serving ${ROOT} at http://localhost:${port}/`);
    resolve(server);
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
