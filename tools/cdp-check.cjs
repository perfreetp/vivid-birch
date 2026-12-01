/* 极简 CDP 调试器：启动无头 Chrome，加载页面，打印异常/控制台与 DOM 状态。
 * 用法：node tools/cdp-check.cjs [url]
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'file:///D:/ccfb/runs/45129/workspace/index.html?time=08:00&roof=b8';
const PORT = 9333;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`,
  '--force-device-scale-factor=1', '--window-size=1600,1000',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(p) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}${p}`); if (r.ok) return await r.json(); } catch {}
    await sleep(250);
  }
  throw new Error('devtools endpoint not ready');
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params }));
        return new Promise((res, rej) => pending.set(mid, { res, rej }));
      },
      events,
      onEvent(fn) { ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) {
          const p = pending.get(msg.id); pending.delete(msg.id);
          if (msg.error) p.rej(new Error(JSON.stringify(msg.error))); else p.res(msg.result);
        } else if (msg.method) { events.push(msg); fn(msg); }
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

    cdp.onEvent((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        console.log('\n===== EXCEPTION =====');
        console.log(d.exception && d.exception.description ? d.exception.description : d.text);
        if (d.stackTrace && d.stackTrace.callFrames) {
          for (const f of d.stackTrace.callFrames.slice(0, 6))
            console.log(`  at ${f.functionName || '(anon)'} ${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1}`);
        }
      }
      if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        const args = (msg.params.args || []).map((a) => a.value || a.description || a.type).join(' ');
        console.log(`[console.${msg.params.type}] ${args}`);
      }
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: URL });
    await sleep(5000);

    const expr = `(() => ({
      chartSegs: document.querySelectorAll('.chart-seg').length,
      ivItems: document.querySelectorAll('.iv-item').length,
      hudAlt: document.getElementById('hudAlt').textContent,
      hudShadow: document.getElementById('hudShadow').textContent,
      roAz: document.getElementById('roAz').textContent,
      selText: document.getElementById('selStatusText').textContent,
      canvasCount: document.querySelectorAll('canvas').length,
      stageW: document.getElementById('stage').width,
      stageH: document.getElementById('stage').height,
      chartChildren: document.getElementById('chart').children.length,
      capMorning: document.getElementById('capMorning').textContent.slice(0,80),
    }))()`;
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log('\n===== DOM STATE =====');
    console.log(JSON.stringify(r.result.value, null, 2));

    cdp.close();
  } catch (e) {
    console.error('CDP script error:', e);
  } finally {
    chrome.kill();
    process.exit(0);
  }
})();
