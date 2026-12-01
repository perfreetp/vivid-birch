// 真实交互序列：默认平纹 8 纬 → 切 2/2 斜纹 → 逐次单步，逐帧截图
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DIR = __dirname;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    userDataDir: path.join(DIR, 'chrome-profile-seq'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto('file:///D:/ccfb/runs/45635/workspace/loom/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__loom, { timeout: 30000 });
  await sleep(1600);

  await page.click('.preset[data-pattern="twill22"]');
  await sleep(600);
  await page.screenshot({ path: path.join(DIR, 'seq-00-pending.png') });

  for (let k = 1; k <= 8; k++) {
    await page.click('#btn-step');
    if (k === 1) {
      await sleep(200); // 打纬动画中段：梭子/筘/新纬滑动
      await page.screenshot({ path: path.join(DIR, 'seq-midbeat.png') });
    }
    await sleep(850); // 等 560ms 打纬动画结束
    const n = await page.$eval('#read-pick', el => el.textContent);
    await page.screenshot({ path: path.join(DIR, `seq-pick-${n.padStart(2, '0')}.png`) });
    console.log('step', k, '-> pick', n);
  }

  const finalState = await page.evaluate(() => window.__loom.state());
  console.log('final', JSON.stringify(finalState));
  await browser.close();
  console.log('errors:', errors.length);
  errors.forEach(e => console.log('ERR', e));
  fs.writeFileSync(path.join(DIR, 'seq-errors.txt'), errors.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
