// 多机位截图，挑选最能看清斜纹生长的视角
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'file:///D:/ccfb/runs/45635/workspace/loom/index.html?seed=8&pattern=twill22&steps=24';
const presets = [
  { name: 'A_top_pi_b055', a: '3.1416', b: '0.55' },
  { name: 'B_pi_b075', a: '3.1416', b: '0.75' },
  { name: 'C_pim25_b06', a: '2.8916', b: '0.6' },
  { name: 'D_pim45_b07', a: '2.6916', b: '0.7' },
  { name: 'E_pi_b095', a: '3.1416', b: '0.95' },
];
(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-cam'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  for (const p of presets) {
    const url = BASE + '&a=' + p.a + '&b=' + p.b;
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__loom, { timeout: 30000 });
    await new Promise(r => setTimeout(r, 2200));
    await page.screenshot({ path: path.join(__dirname, 'cam-' + p.name + '.png') });
    const cam = await page.evaluate(() => {
      const c = window.__loom.camera;
      return { alpha: c.alpha, beta: c.beta, radius: +c.radius.toFixed(2), tx: +c.target.x.toFixed(2), tz: +c.target.z.toFixed(2), px: +c.position.x.toFixed(2), py: +c.position.y.toFixed(2), pz: +c.position.z.toFixed(2) };
    });
    console.log(p.name, JSON.stringify(cam));
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
