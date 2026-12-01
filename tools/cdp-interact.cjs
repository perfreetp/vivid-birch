/* 交互冒烟测试：CDP 真实输入点击楼顶 / 时段 / 滑块，并截图。
 * 用法：node tools/cdp-interact.cjs
 */
const { spawn } = require('child_process');
const fs = require('fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/45129/workspace/index.html?time=09:00';
const PORT = 9335;
const OUT = 'D:/ccfb/runs/45129/workspace/tools/shots/interact-b3.png';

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
async function evalJs(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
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
    await cdp.send('Page.navigate', { url: URL });
    await sleep(5000);

    // 1) 计算 b3（西北高塔）屋顶中心的客户端坐标
    const clickAt = await evalJs(cdp, `(() => {
      const o = window.__obs, cam = o.cam, L = o.L, G = o.G;
      const b = L.buildings.find(x => x.id === 'b3');
      const P = { x: (b.x0+b.x1)/2, y: b.h, z: (b.z0+b.z1)/2 };
      const [sx, sy] = G.project(cam, P);
      const r = document.getElementById('stage').getBoundingClientRect();
      return { x: Math.round(r.left + sx), y: Math.round(r.top + sy), sx: +sx.toFixed(1), sy: +sy.toFixed(1),
               rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
    })()`);
    console.log('b3 roof click target:', JSON.stringify(clickAt));

    // 2) 真实鼠标点击
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clickAt.x, y: clickAt.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clickAt.x, y: clickAt.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clickAt.x, y: clickAt.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(1200);

    const afterClick = await evalJs(cdp, `(() => ({
      selected: window.__obs.state.selected.buildingId,
      point: window.__obs.state.selected.point,
      selName: document.getElementById('selName').textContent,
      pill: document.getElementById('selStatusText').textContent,
      ivItems: document.querySelectorAll('.iv-item').length,
      chartSegs: document.querySelectorAll('.chart-seg').length,
      markerX: document.getElementById('markerLine').getAttribute('x1'),
    }))()`);
    console.log('after roof click:', JSON.stringify(afterClick, null, 1));

    // 3) 点击第一条时段条目
    const ivClick = await evalJs(cdp, `(() => {
      const item = document.querySelectorAll('.iv-item')[0];
      if (!item) return 'no iv-item';
      const mid = item.dataset.mid;
      item.click();
      return mid;
    })()`);
    await sleep(900);
    const afterIv = await evalJs(cdp, `({ time: window.__obs.state.time, clock: document.getElementById('clockBig').textContent, hud: document.getElementById('hudTime').textContent })`);
    console.log('interval click mid=' + ivClick, '->', JSON.stringify(afterIv));

    // 4) 拖动滑块到 15:00
    await evalJs(cdp, `(() => { const r = document.getElementById('timeRange'); r.value = '15'; r.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(900);
    const afterSlider = await evalJs(cdp, `({ time: window.__obs.state.time, hudAlt: document.getElementById('hudAlt').textContent, hudAz: document.getElementById('hudAz').textContent, hudShadow: document.getElementById('hudShadow').textContent, activePreset: document.querySelector('.btn-preset.active')?.dataset.time })`);
    console.log('slider ->', JSON.stringify(afterSlider));

    // 5) 截图（CDP）
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
    console.log('screenshot saved:', OUT);

    cdp.close();
  } catch (e) { console.error('INTERACT TEST ERROR:', e); } finally { chrome.kill(); process.exit(0); }
})();
