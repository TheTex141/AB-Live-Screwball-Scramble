#!/usr/bin/env node
/*
 * AB LIVE — Screwball Scramble Controller
 * Zero-dependency Node.js server: serves the control panel and a live JSON feed for vMix.
 *
 *   node server.js            → http://localhost:8088
 *   PORT=9000 node server.js  → custom port
 *
 * vMix: Data Sources → JSON → URL  http://<this-pc>:8088/output.json
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 8088;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const OUTPUT_FILE = path.join(DATA_DIR, 'output.json');

const { buildOutput, buildFull, defaultState, sanitizeState } = require('./public/scramble.js');

// ---------------------------------------------------------------- state
fs.mkdirSync(DATA_DIR, { recursive: true });
let state = defaultState();
try { state = sanitizeState(JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))); } catch { /* first run */ }

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
      // also mirror the vMix feed to disk so vMix can read it as a local file if preferred
      fs.writeFileSync(OUTPUT_FILE, JSON.stringify(buildOutput(state, Date.now()), null, 2));
    } catch (e) { console.error('Save failed:', e.message); }
  }, 150);
}
persist();

// ---------------------------------------------------------------- live updates (SSE)
const clients = new Set();
function broadcast() {
  const msg = `data: ${JSON.stringify({ state, serverNow: Date.now() })}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// keep the on-disk output.json ticking while the stopwatch runs
setInterval(() => { if (state.timer.running) persist(); }, 500);

// ---------------------------------------------------------------- http
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  });
  res.end(body);
}
const json = (res, obj, code = 200) => send(res, code, JSON.stringify(obj, null, 2));

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (c) => { buf += c; if (buf.length > 1e6) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => resolve(buf));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'OPTIONS') return send(res, 204, '');

  // --- vMix feeds
  if (p === '/output.json' || p === '/vmix.json') return json(res, buildOutput(state, Date.now()));
  if (p === '/data.json') return json(res, buildFull(state, Date.now()));

  // --- control API
  if (p === '/api/state' && req.method === 'GET') return json(res, { state, serverNow: Date.now() });
  if (p === '/api/state' && (req.method === 'PUT' || req.method === 'POST')) {
    try {
      const incoming = JSON.parse(await readBody(req));
      state = sanitizeState(incoming.state || incoming);
      state.rev = (state.rev || 0) + 1;
      persist(); broadcast();
      return json(res, { ok: true, rev: state.rev, serverNow: Date.now() });
    } catch (e) { return json(res, { ok: false, error: e.message }, 400); }
  }
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    res.write(`data: ${JSON.stringify({ state, serverNow: Date.now() })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/info') return json(res, { port: PORT, addresses: lanAddresses(), clients: clients.size });

  // --- the local server is its own backend, so never point the page at the hosted database
  if (p === '/config.js') return send(res, 200, 'window.SCRAMBLE_CONFIG = { databaseURL: "" };', 'text/javascript');

  // --- static
  let file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : decodeURIComponent(p)));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
});

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

server.listen(PORT, () => {
  console.log('\n  AB LIVE  ·  Screwball Scramble Controller');
  console.log('  ─────────────────────────────────────────');
  console.log(`  Control panel : http://localhost:${PORT}/`);
  console.log(`  vMix JSON     : http://localhost:${PORT}/output.json`);
  for (const ip of lanAddresses()) console.log(`  On the LAN    : http://${ip}:${PORT}/output.json`);
  console.log(`  Local file    : ${OUTPUT_FILE}\n`);
});
