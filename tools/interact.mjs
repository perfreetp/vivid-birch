/* Real-input interaction test: CDP mouse drag on the lever + click a gear.
 * Usage: node tools/interact.mjs */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, 'shots'), { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const URL = 'file:///D:/ccfb/runs/45631/workspace/index.html';

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-first-run', '--no-default-browser-check', '--window-size=1920,1080', '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', URL,
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* wait */ }
    await sleep(250);
  }
  throw new Error('no devtools');
}
const ws = new WebSocket(await getWsUrl());
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0; const pending = new Map(); const pageErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
  if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(msg.params.exceptionDetails.text);
});
const rpc = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
await rpc('Runtime.enable'); await rpc('Page.enable');
for (let i = 0; i < 60; i++) {
  const r = await rpc('Runtime.evaluate', { expression: '!!window.__mecha', returnByValue: true });
  if (r.result?.value) break;
  await sleep(250);
}
await sleep(1500);
const evalJs = async (expr) => {
  const r = await rpc('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) console.log('[eval error]', r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};
const mouse = (type, x, y, extra = {}) => rpc('Input.dispatchMouseEvent', { type, x, y, ...extra });

let failures = 0;
const assert = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

// Coordinate pipeline check + target screen positions
const coords = JSON.parse(await evalJs(`(() => {
  const m = window.__mecha, v = m.viewport, P = window.PIXI;
  const q = m.state().lever.Q;
  const lp = v.toGlobal(new P.Point(q.x, q.y));
  const g2 = m.state().gears[2].center;
  const gp = v.toGlobal(new P.Point(g2.x, g2.y));
  const cv = document.querySelector('#stage-host canvas').getBoundingClientRect();
  return JSON.stringify({ lever:{x:lp.x,y:lp.y}, g2:{x:gp.x,y:gp.y}, rect:{l:cv.left,t:cv.top,w:cv.width,h:cv.height}, dpr:window.devicePixelRatio });
})()`));
console.log('coords', JSON.stringify(coords));

// --- Real drag on the lever: press at carriage, drag 170px to the left ---
const L = coords.lever;
await mouse('mouseMoved', L.x, L.y);
await sleep(120);
await mouse('mousePressed', L.x, L.y, { button: 'left', buttons: 1, clickCount: 1 });
for (let i = 1; i <= 12; i++) {
  await mouse('mouseMoved', L.x - 170 * (i / 12), L.y, { buttons: 1 });
  await sleep(28);
}
await mouse('mouseReleased', L.x - 170, L.y, { button: 'left', buttons: 0, clickCount: 1 });
await sleep(600);
const uAfterDrag = await evalJs('window.__mecha.getU()');
console.log('u after lever drag =', uAfterDrag);
assert(uAfterDrag > 0.85, `real pointer drag drives lever to u=${uAfterDrag}`);
const frontTxt = await evalJs(`document.getElementById('tl-front').textContent`);
assert(/100%|9[0-9]%/.test(frontTxt), `timeline front readout updates: ${frontTxt}`);

// --- Real click on G2 gear ---
const G = coords.g2;
await mouse('mouseMoved', G.x, G.y); await sleep(100);
await mouse('mousePressed', G.x, G.y, { button: 'left', buttons: 1, clickCount: 1 });
await sleep(60);
await mouse('mouseReleased', G.x, G.y, { button: 'left', buttons: 0, clickCount: 1 });
await sleep(500);
const activeChip = await evalJs(`document.querySelector('.gear-chip.active')?.textContent || ''`);
const insTitle = await evalJs(`document.getElementById('ins-title').textContent`);
const insZ = await evalJs(`document.getElementById('ins-z').textContent`);
const insTheta = await evalJs(`document.getElementById('ins-theta').textContent`);
console.log('chip:', activeChip, '| inspector:', insTitle, '| z:', insZ, '| theta:', insTheta);
assert(activeChip.includes('G2'), `gear click selects G2 chip (got "${activeChip}")`);
assert(insTitle.includes('G2'), `inspector shows G2 (got "${insTitle}")`);
assert(insZ.includes('20'), `inspector shows 20 teeth (got "${insZ}")`);
assert(insTheta.includes('°'), `inspector shows live angle (got "${insTheta}")`);

// screenshot of the interaction result
const shot = await rpc('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(here, 'shots', 'interact.png'), Buffer.from(shot.data, 'base64'));
console.log('saved tools/shots/interact.png');
assert(pageErrors.length === 0, 'no page exceptions (' + pageErrors.join('; ') + ')');

ws.close(); chrome.kill();
setTimeout(() => { console.log(failures ? `\n${failures} INTERACTION CHECK(S) FAILED` : '\nINTERACTION CHECKS PASSED'); process.exit(failures ? 1 : 0); }, 300);
