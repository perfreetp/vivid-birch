/* 移动端布局校验：Emulation 强制 414x900，检查横向溢出并截图。 */
const { spawn } = require('child_process');
const fs = require('fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/45129/workspace/index.html?time=09:00';
const PORT = 9336;
const OUT = 'D:/ccfb/runs/45129/workspace/tools/shots/v5-mobile-emulated.png';
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`, '--window-size=1200,900', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(p) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}${p}`); if (r.ok) return await r.json(); } catch {}
    await sleep(250);
  }
  throw new Error('devtools not ready');
}
function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0; const pending = new Map();
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params }));
        return new Promise((res, rej) => pending.set(mid, { res, rej }));
      },
      onMessage(fn) { ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
        else fn(msg);
      }); },
      close() { ws.close(); },
    }));
    ws.addEventListener('error', reject);
  });
}
(async () => {
  try {
    await getJson('/json/version');
    const list = await getJson('/json/list');
    const page = list.find((t) => t.type === 'page');
    const cdp = await connectWs(page.webSocketDebuggerUrl);
    cdp.onMessage((msg) => {
      if (msg.method === 'Runtime.exceptionThrown')
        console.log('PAGE EXC:', msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 414, height: 900, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Page.navigate', { url: URL });
    await sleep(5500);
    const metrics = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
      const de = document.documentElement;
      const offenders = [];
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > 414 + 1 || r.left < -1)) {
          offenders.push({ tag: el.tagName, id: el.id || '', cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className)?.toString().slice(0, 40),
            left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
        }
      });
      return JSON.stringify({ inner: [window.innerWidth, window.innerHeight], scrollW: de.scrollWidth, clientW: de.clientWidth,
        wrap: (() => { const r = document.getElementById('stageWrap').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
        hud: (() => { const r = document.getElementById('hud').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; })(),
        offenders: offenders.slice(0, 18) });
    })()` });
    console.log(metrics.result.value);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
    console.log('saved', OUT);
    cdp.close();
  } catch (e) { console.error('TEST ERROR:', e); } finally { chrome.kill(); process.exit(0); }
})();
