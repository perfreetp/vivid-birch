/* Verify the auto slow-push button drives u 0->1 on its own and completes. */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, 'shots'), { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-first-run', '--no-default-browser-check', '--window-size=1920,1080', '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist',
  'file:///D:/ccfb/runs/45631/workspace/index.html',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)) break; } catch {}
  await sleep(250);
}
const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
});
const rpc = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id: i, method, params })); });
await rpc('Runtime.enable');
for (let i = 0; i < 60; i++) { const r = await rpc('Runtime.evaluate', { expression: '!!window.__mecha', returnByValue: true }); if (r.result?.value) break; await sleep(250); }
await sleep(1000);
const ev = async (x) => (await rpc('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;

// choose the 9s speed for the test, then click the auto button
await ev(`document.getElementById('speed-sel').value='9000'; document.getElementById('speed-sel').dispatchEvent(new Event('change'))`);
await ev(`document.getElementById('btn-auto').click()`);
const btnLabel0 = await ev(`document.getElementById('btn-auto').textContent`);
console.log('auto button label:', btnLabel0);

let midShot = false;
const samples = [];
for (let t = 0; t < 24; t++) {
  await sleep(1000);
  const u = await ev(`window.__mecha.getU()`);
  const label = await ev(`document.getElementById('btn-auto').textContent`);
  samples.push(`${t + 1}s:u=${Number(u).toFixed(2)}`);
  if (!midShot && u > 0.45 && u < 0.6) {
    const shot = await rpc('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(here, 'shots', 'auto-mid.png'), Buffer.from(shot.data, 'base64'));
    midShot = true;
    console.log('saved auto-mid.png at u=' + u);
  }
  if (u >= 1) { console.log('reached u=1 at ~' + (t + 1) + 's, button:', label); break; }
}
await sleep(800);
const endShot = await rpc('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(here, 'shots', 'auto-end.png'), Buffer.from(endShot.data, 'base64'));
console.log(samples.join('  '));
const uEnd = await ev(`window.__mecha.getU()`);
const finalLabel = await ev(`document.getElementById('btn-auto').textContent`);
const toast = await ev(`document.getElementById('toast').textContent`);
console.log('final u:', uEnd, '| button:', finalLabel, '| toast:', toast.slice(0, 60));
let fail = 0;
if (!(uEnd > 0.99)) { console.log('FAIL auto did not complete'); fail++; }
if (!/自动慢推/.test(finalLabel)) { console.log('FAIL button did not reset'); fail++; }
if (errors.length) { console.log('PAGE ERRORS:', errors); fail++; }
ws.close(); chrome.kill();
setTimeout(() => process.exit(fail ? 1 : 0), 300);
