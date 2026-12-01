const puppeteer = require('puppeteer-core');
const path = require('path');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-metrics'),
    args: ['--no-sandbox', '--window-size=1600,1000'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  await page.goto('file:///D:/ccfb/runs/45635/workspace/loom/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 2500));
  const metrics = await page.evaluate(() => {
    const sel = ['#force', '#compact-bar', '.scale-labels', '#speed', '#speed-val', 'details.params', '#wd', '#pd'];
    const out = {};
    for (const s of sel) {
      const el = document.querySelector(s);
      if (!el) { out[s] = null; continue; }
      const r = el.getBoundingClientRect();
      out[s] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) };
    }
    // scale-labels text nodes positions
    const sl = document.querySelector('.scale-labels');
    out._scaleChildren = sl ? [...sl.children].map(c => { const r = c.getBoundingClientRect(); return { t: c.textContent, y: Math.round(r.y), b: Math.round(r.bottom) }; }) : null;
    const forceLabel = document.querySelector('#force').closest('.slider').querySelector('label').getBoundingClientRect();
    out._forceLabel = { y: Math.round(forceLabel.y), b: Math.round(forceLabel.bottom) };
    const speedLabel = document.querySelector('#speed').closest('.slider').querySelector('label').getBoundingClientRect();
    out._speedLabel = { y: Math.round(speedLabel.y), b: Math.round(speedLabel.bottom) };
    out.panelScrollH = document.getElementById('panel').scrollHeight;
    out.panelClientH = document.getElementById('panel').clientHeight;
    return out;
  });
  console.log(JSON.stringify(metrics, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
