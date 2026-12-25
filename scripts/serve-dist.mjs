// Minimal static server for dist/ that behaves like Cloudflare Pages for
// performance testing: brotli/gzip compression, immutable caching for
// fingerprinted assets, directory indexes and the custom 404 page.
//   node scripts/serve-dist.mjs [port]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve('dist');
const PORT = Number(process.argv[2] ?? 4350);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.yml': 'text/yaml',
};
const COMPRESSIBLE = /^(text\/|application\/(json|xml)|image\/svg)/;

async function resolve(urlPath) {
  let p = path.join(ROOT, decodeURIComponent(urlPath));
  if (!p.startsWith(ROOT)) return null;
  try {
    const s = await stat(p);
    if (s.isDirectory()) p = path.join(p, 'index.html');
    await stat(p);
    return p;
  } catch {
    try { await stat(`${p}.html`); return `${p}.html`; } catch { return null; }
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = await resolve(url.pathname);
    let status = 200;
    if (!file) { file = path.join(ROOT, '404.html'); status = 404; }
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    let body = await readFile(file);
    const headers = { 'content-type': type, 'x-content-type-options': 'nosniff' };
    headers['cache-control'] = url.pathname.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
    const accept = req.headers['accept-encoding'] ?? '';
    if (COMPRESSIBLE.test(type)) {
      if (accept.includes('br')) { body = zlib.brotliCompressSync(body); headers['content-encoding'] = 'br'; }
      else if (accept.includes('gzip')) { body = zlib.gzipSync(body); headers['content-encoding'] = 'gzip'; }
      headers.vary = 'accept-encoding';
    }
    res.writeHead(status, headers);
    res.end(body);
  })
  .listen(PORT, () => console.log(`Serving dist/ on http://localhost:${PORT}`));
