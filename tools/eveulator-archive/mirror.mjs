#!/usr/bin/env node
// Serve an eveulator snapshot (from scrape.mjs) offline: the front end, the PVE catalog and the
// sites' rats. Fights, fit previews and zKillboard imports run on eveulator's own server, so
// every other /api route answers 501 and the page shows its own error for it.
//
//   node tools/eveulator-archive/mirror.mjs [--snapshot _local/eveulator/2026-12-08] [--port 26620]
//
// Without --snapshot the newest folder under _local/eveulator is served.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
  return acc;
}, []));
const BASE = path.resolve('_local/eveulator');
const SNAP = path.resolve(args.snapshot || path.join(BASE, fs.readdirSync(BASE).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1)));
const PORT = Number(args.port || 26620);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg',
};

// The page loads three.js through an import map pointing at jsdelivr; point it at the snapshot's copy.
function indexHtml() {
  return fs.readFileSync(path.join(SNAP, 'site/index.html'), 'utf8')
    .replaceAll('https://cdn.jsdelivr.net/npm/three@0.160.0/', '/vendor/three/');
}

function sendFile(res, file) {
  const inside = path.resolve(file);
  if (!inside.startsWith(SNAP + path.sep) || !fs.existsSync(inside) || !fs.statSync(inside).isFile()) return notFound(res);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(inside)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(inside).pipe(res);
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const notFound = res => json(res, 404, { detail: 'Not Found' });

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://local');
  const p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
    return res.end(indexHtml());
  }
  if (p === '/api/pve/catalog') return sendFile(res, path.join(SNAP, 'api/pve/catalog.json'));
  if (p.startsWith('/api/pve/site/')) {
    const k = Number(url.searchParams.get('variant') || 0);
    const name = encodeURIComponent(p.slice('/api/pve/site/'.length)) + (k > 0 ? `~v${k}` : '') + '.json';
    return sendFile(res, path.join(SNAP, 'api/pve/site', name));
  }
  // The page asks /api/me for the EVE sign-in state on load; signed out is the honest answer here.
  if (p === '/api/me') return json(res, 200, { ok: true, enabled: false, character: null });
  if (p.startsWith('/api/') || p.startsWith('/ws/') || p.startsWith('/auth/')) {
    return json(res, 501, { ok: false, error: `Offline archive (${path.basename(SNAP)}): ${p} runs on eveulator's own server.` });
  }
  if (p.startsWith('/vendor/')) return sendFile(res, path.join(SNAP, p));
  return sendFile(res, path.join(SNAP, 'site', p));
}).listen(PORT, '127.0.0.1', () => console.log(`eveulator snapshot ${SNAP} on http://127.0.0.1:${PORT}/`));
