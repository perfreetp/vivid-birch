/* 检查主 Fabric 画布对象包围盒与相机参数：node tools/cdp-inspect.cjs [url] */
const { spawn } = require('child_process');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'file:///D:/ccfb/runs/45129/workspace/index.html?time=09:00&roof=b3';
const PORT = 9334;
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`, '--force-device-scale-factor=1',
  '--window-size=1600,1000', 'about:blank',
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
        console.log('EXCEPTION:', msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: URL });
    await sleep(5000);
    const expr = `(() => {
      const o = window.__obs; if (!o) return 'no __obs';
      const cam = o.cam;
      const objs = o.fc.getObjects().map((x, i) => {
        const bb = x.getBoundingRect ? x.getBoundingRect() : null;
        const craneFill = ['#232d4e', '#151c33', '#2b3760'].includes(x.fill);
        return { i, type: x.type, meta: x.roofMeta && x.roofMeta.buildingId,
          left: Math.round(x.left||0), top: Math.round(x.top||0),
          bx: bb ? Math.round(bb.left) : null, by: bb ? Math.round(bb.top) : null,
          w: bb ? Math.round(bb.width) : Math.round(x.width||0), h: bb ? Math.round(bb.height) : Math.round(x.height||0),
          fill: typeof x.fill === 'string' ? x.fill.slice(0,22) : (x.fill && x.fill.type) || null,
          stroke: x.stroke ? String(x.stroke).slice(0,18) : null,
          pts: (x.type === 'polygon' && craneFill) ? x.points.map((p) => [Math.round(p.x), Math.round(p.y)]) : undefined };
      });
      return JSON.stringify({ inner: [window.innerWidth, window.innerHeight], wrap: [document.getElementById('stageWrap').clientWidth, document.getElementById('stageWrap').clientHeight], cam: {K:+cam.K.toFixed(2),CX:+cam.CX.toFixed(1),CY:+cam.CY.toFixed(1),W:cam.W,H:cam.H}, count: objs.length, objs }, null, 1);
    })()`;
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) console.log('EVAL EXC:', JSON.stringify(r.exceptionDetails).slice(0, 800));
    console.log(r.result ? r.result.value : JSON.stringify(r));
    cdp.close();
  } catch (e) { console.error(e); } finally { chrome.kill(); process.exit(0); }
})();
