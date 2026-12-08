#!/usr/bin/env node
// Archive https://eveulator.fly.dev/ for offline comparison with what our server serves:
// the front end (page, scripts, styles, skyboxes, audio, mode icons, three.js), the PVE
// catalog and every site's rats. Fits, recordings and account data are left out on purpose.
//
//   node tools/eveulator-archive/scrape.mjs [--out _local/eveulator] [--date YYYY-MM-DD] [--delay 1000]
//
// Writes <out>/<date>/:
//   site/...                      files as the server serves them (site/index.html, site/static/app.js, ...)
//   vendor/three/...              three.js 0.160 from jsdelivr, for the offline mirror's import map
//   api/pve/catalog.json          GET /api/pve/catalog, bytes as received
//   api/pve/site/<id>.json        GET /api/pve/site/<id>, id URI-encoded (':' is not allowed in Windows names)
//   api/pve/site/<id>~v<k>.json   GET /api/pve/site/<id>?variant=k, for each further layout the site lists
//   manifest.json                 every URL asked for: status, bytes, sha256, etag, last-modified, time
// A rerun with the same --date resumes: files already on disk are not fetched again.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ORIGIN = 'https://eveulator.fly.dev';
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';
const UA = 'eveulator-archive/1.0 (personal offline snapshot; 1 request per second)';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
  return acc;
}, []));
const OUT = path.resolve(args.out || '_local/eveulator');
const DATE = args.date || new Date().toISOString().slice(0, 10);
const DELAY = Number(args.delay || 1000);
const ROOT = path.join(OUT, DATE);
const MANIFEST = path.join(ROOT, 'manifest.json');

const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : { origin: ORIGIN, started: new Date().toISOString(), urls: {} };
const saveManifest = () => { manifest.updated = new Date().toISOString(); fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1)); };

const sleep = ms => new Promise(r => setTimeout(r, ms));
let lastRequest = 0;

// Fetch url into file (relative to ROOT). Returns the body as a Buffer, or null when the server has no such file.
// Already on disk: read it back, no request. 429/5xx and network errors: back off and retry.
async function grab(url, file) {
  const abs = path.join(ROOT, file);
  if (fs.existsSync(abs)) {
    const body = fs.readFileSync(abs);
    // Written by a run that stopped before its next manifest save: record what is on disk.
    manifest.urls[url] ??= { file, status: 200, bytes: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'), fetched: null };
    return body;
  }
  if (manifest.urls[url]?.status === 404) return null;
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequest + DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    let res, body;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA } });
      body = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      res = null;
      if (attempt >= 6) throw new Error(`${url}: ${e.message}`);
    }
    if (res && res.ok) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, body);
      manifest.urls[url] = {
        file, status: res.status, bytes: body.length,
        sha256: crypto.createHash('sha256').update(body).digest('hex'),
        etag: res.headers.get('etag'), last_modified: res.headers.get('last-modified'),
        content_type: res.headers.get('content-type'), fetched: new Date().toISOString(),
      };
      return body;
    }
    if (res && (res.status === 404 || res.status === 403 || res.status === 410)) {
      manifest.urls[url] = { file, status: res.status, fetched: new Date().toISOString() };
      return null;
    }
    if (attempt >= 6) throw new Error(`${url}: HTTP ${res ? res.status : 'network error'} after ${attempt + 1} tries`);
    const backoff = Math.min(60000, 2000 * 2 ** attempt);
    console.warn(`  ${url}: ${res ? 'HTTP ' + res.status : 'network error'}, retrying in ${backoff / 1000}s`);
    await sleep(backoff);
  }
}

// ---------- front end ----------
// The page and its scripts name their files as literal '/static/...' strings; follow those through
// every HTML/JS/CSS file found. The ones built from template strings are listed below by hand
// (from app.js and menusky.js as of 2026-12-08).
async function frontEnd() {
  const seen = new Set();
  const queue = ['/'];
  const enqueue = p => { if (!seen.has(p)) { seen.add(p); queue.push(p); } };
  seen.add('/');
  while (queue.length) {
    const p = queue.shift();
    const file = p === '/' ? 'site/index.html' : 'site' + p;
    const body = await grab(ORIGIN + p, file);
    if (!body || !/\.(html|js|css)$|^\/$/.test(p)) continue;
    const text = body.toString('utf8');
    for (const m of text.matchAll(/["'`(](\/static\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)/g)) enqueue(m[1]);
  }

  // Skyboxes: /static/sky/index.json lists ids; each is a cube map of six faces (menusky.js, space3d.js).
  const skyIndex = await grab(ORIGIN + '/static/sky/index.json', 'site/static/sky/index.json');
  const skies = skyIndex ? JSON.parse(skyIndex.toString('utf8')) : [];
  for (const s of skies) for (const face of ['px', 'nx', 'py', 'ny', 'pz', 'nz']) {
    await grab(`${ORIGIN}/static/sky/${s.id}/${face}.jpg`, `site/static/sky/${s.id}/${face}.jpg`);
  }
  // Audio clips and mode icons named in app.js. The sfx clips are optional there (a synth stands in).
  for (const k of ['shield', 'armor', 'hull', 'death']) await grab(`${ORIGIN}/static/audio/alerts/${k}.mp3`, `site/static/audio/alerts/${k}.mp3`);
  for (const f of ['lock-start', 'lock-done', 'engage']) await grab(`${ORIGIN}/static/audio/sfx/${f}.mp3`, `site/static/audio/sfx/${f}.mp3`);
  for (const k of ['defense', 'sharpshooter', 'propulsion']) await grab(`${ORIGIN}/static/modes/${k}.png`, `site/static/modes/${k}.png`);

  // three.js from the import map, plus every addon the scripts import and the addons' own relative imports.
  const threeFiles = new Set(['build/three.module.js']);
  for (const f of fs.readdirSync(path.join(ROOT, 'site/static')).filter(f => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(ROOT, 'site/static', f), 'utf8');
    for (const m of text.matchAll(/['"]three\/addons\/([^'"]+)['"]/g)) threeFiles.add('examples/jsm/' + m[1]);
  }
  const done = new Set();
  while (threeFiles.size > done.size) {
    for (const rel of [...threeFiles]) {
      if (done.has(rel)) continue;
      done.add(rel);
      const body = await grab(THREE_CDN + rel, 'vendor/three/' + rel);
      if (!body || !rel.startsWith('examples/')) continue;
      for (const m of body.toString('utf8').matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
        threeFiles.add(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
      }
    }
  }
  saveManifest();
}

// ---------- PVE data ----------
async function pve() {
  const catalogBody = await grab(ORIGIN + '/api/pve/catalog', 'api/pve/catalog.json');
  if (!catalogBody) throw new Error('no PVE catalog');
  const catalog = JSON.parse(catalogBody.toString('utf8'));
  console.log(`catalog: ${catalog.length} sites`);
  let n = 0, missing = 0;
  for (const site of catalog) {
    const id = encodeURIComponent(site.id);
    const body = await grab(`${ORIGIN}/api/pve/site/${id}`, `api/pve/site/${id}.json`);
    if (!body) missing++;
    // A site with more than one layout lists them in `variants`; the page asks for each with ?variant=k.
    const variants = body ? JSON.parse(body.toString('utf8')).variants : null;
    for (let k = 1; variants && k < variants.length; k++) {
      await grab(`${ORIGIN}/api/pve/site/${id}?variant=${k}`, `api/pve/site/${id}~v${k}.json`);
    }
    if (++n % 50 === 0 || n === catalog.length) {
      saveManifest();
      console.log(`  sites ${n}/${catalog.length}${missing ? `, ${missing} missing` : ''}`);
    }
  }
}

fs.mkdirSync(ROOT, { recursive: true });
console.log(`snapshot → ${ROOT}`);
try {
  await frontEnd();
  console.log(`front end: ${Object.values(manifest.urls).filter(u => u.file.startsWith('site/') || u.file.startsWith('vendor/')).length} files`);
  await pve();
  manifest.finished = new Date().toISOString();
} finally {
  saveManifest();
}
const failed = Object.entries(manifest.urls).filter(([, u]) => u.status !== 200);
console.log(`done: ${Object.keys(manifest.urls).length} URLs, ${failed.length} not found`);
for (const [u, r] of failed) console.log(`  ${r.status} ${u}`);
