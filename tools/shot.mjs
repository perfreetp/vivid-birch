/* Headless Chrome CDP screenshot harness — no dependencies (Node 26 built-in WebSocket/fetch).
 * Usage: node tools/shot.mjs
 * Captures u = 0, 0.5, 1 and a gear-selected inspector shot into tools/shots/. */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
mkdirSync(join(here, 'shots'), { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.SHOT_PORT || 9333);
const WIN_W = Number(process.env.SHOT_W || 1920);
const WIN_H = Number(process.env.SHOT_H || 1080);
const PREFIX = process.env.SHOT_PREFIX || '';
const URL = process.env.SHOT_URL || 'file:///D:/ccfb/runs/45631/workspace/index.html';

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  '--no-first-run',
  '--no-default-browser-check',
  `--window-size=${WIN_W},${WIN_H}`,
  '--hide-scrollbars',
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--ignore-gpu-blocklist',
  URL,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('DevTools endpoint never came up');
}

const wsUrl = await getWsUrl();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

let msgId = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    errors.push('EXCEPTION: ' + (d.exception?.description || d.text));
    console.log('[page error]', d.exception?.description || d.text);
  }
  if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
    const text = msg.params.args.map((a) => a.value || a.description || '').join(' ');
    errors.push(msg.params.type + ': ' + text);
    console.log('[console.' + msg.params.type + ']', text.slice(0, 500));
  }
});
function rpc(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await rpc('Runtime.enable');
await rpc('Page.enable');

// wait for the app hook
let hookReady = false;
for (let i = 0; i < 60; i++) {
  const r = await rpc('Runtime.evaluate', { expression: '!!window.__mecha && !!window.PIXI', returnByValue: true });
  if (r.result?.value) { hookReady = true; break; }
  await sleep(250);
}
if (!hookReady) { console.log('HOOK NEVER READY — page errors above'); }
await sleep(1200);

async function evalJs(expr) {
  const r = await rpc('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) console.log('[eval exception]', r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}

async function shot(name) {
  const r = await rpc('Page.captureScreenshot', { format: 'png' });
  const path = join(here, 'shots', PREFIX + name + '.png');
  writeFileSync(path, Buffer.from(r.data, 'base64'));
  console.log('saved', path);
}

const shots = [
  ['u000', 0, null],
  ['u025', 0.25, null],
  ['u050', 0.5, null],
  ['u075', 0.75, null],
  ['u100', 1, null],
  ['sel-g3', 0.55, 3],
  ['sel-g5', 1, 5],
];
for (const [name, u, sel] of shots) {
  await evalJs(`window.__mecha.setU(${u})`);
  if (sel !== null) await evalJs(`window.__mecha.select(${sel})`);
  else await evalJs(`window.__mecha.select(null)`);
  await sleep(1000);
  // dump a few live readings for the record
  const info = await evalJs(`(() => { const s = window.__mecha.state(); return JSON.stringify({u:s.u, gears:s.gears.map(g=>g.deltaDeg.toFixed(1)), stages:s.stages.map(x=>x.status+':'+(x.phi*180/Math.PI).toFixed(0))}); })()`);
  console.log(name, info);
  await shot(name);
}

console.log(errors.length ? `\n${errors.length} page error/warning(s)` : '\nNo page console errors.');
ws.close();
chrome.kill();
setTimeout(() => process.exit(0), 400);
