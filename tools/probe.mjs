/* One-off probe: load the HTTP-served artifact fragment and report parse errors. */
import { spawn } from 'node:child_process';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9338;
const URL = process.env.PROBE_URL || 'http://127.0.0.1:8123/artifact.html';
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  '--no-first-run', '--window-size=1200,900', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', URL], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l[0]?.webSocketDebuggerUrl) break; } catch {} await sleep(250); }
const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPTION DETAIL:', JSON.stringify(m.params.exceptionDetails, null, 1));
  if (m.method === 'Log.entryAdded') console.log('LOG:', JSON.stringify(m.params.entry));
});
const rpc = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, { resolve: res }); ws.send(JSON.stringify({ id: i, method, params })); });
await rpc('Runtime.enable'); await rpc('Log.enable');
await sleep(5000);
const r = await rpc('Runtime.evaluate', { expression: `JSON.stringify({PIXI:typeof PIXI, vp:typeof window.pixi_viewport, kin:typeof window.MECHA_KIN, draw:typeof window.MECHA_DRAW, render:typeof window.MECHA_RENDER, hook:typeof window.__mecha})`, returnByValue: true });
console.log('GLOBALS:', r.result?.value);
const res = await rpc('Runtime.evaluate', { expression: `performance.getEntriesByType('resource').map(e=>e.name.split('/').pop()+':'+e.responseStatus).join(', ')`, returnByValue: true });
console.log('RESOURCES:', res.result?.value);
ws.close(); chrome.kill(); setTimeout(() => process.exit(0), 300);
