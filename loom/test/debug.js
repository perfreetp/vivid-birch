const puppeteer = require('puppeteer-core');
const path = require('path');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2] || 'file:///D:/ccfb/runs/45635/workspace/loom/index.html';
(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-dbg'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1600,1000'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0, 500)));
  page.on('pageerror', e => console.log('PAGEERROR', (e.stack || e.message).slice(0, 800)));
  page.on('requestfailed', r => console.log('REQFAIL', r.url(), r.failure() && r.failure().errorText));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await new Promise(r => setTimeout(r, 8000));
  const info = await page.evaluate(() => ({
    babylon: !!window.BABYLON,
    weave: !!window.WeaveModel,
    loom: !!window.__loom,
    fatal: (document.getElementById('fatal') || {}).textContent,
    fatalHidden: document.getElementById('fatal') ? document.getElementById('fatal').hidden : null,
    loadingDisplay: document.getElementById('loading') ? document.getElementById('loading').style.display : null,
    canvasSize: (() => { const c = document.getElementById('renderCanvas'); return c ? { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight } : null; })(),
    webgl: (() => { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { return 'err:' + e.message; } })(),
  }));
  console.log('INFO', JSON.stringify(info, null, 2));
  await page.screenshot({ path: path.join(__dirname, 'debug-shot.png') });
  await browser.close();
})().catch(e => { console.error('SCRIPT ERR', e); process.exit(1); });
