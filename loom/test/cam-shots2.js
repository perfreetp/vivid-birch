// Z 轴方向机位：让经纱（X）横铺屏幕、纬序（Z）纵向生长，斜纹斜线可读
const puppeteer = require('puppeteer-core');
const path = require('path');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'file:///D:/ccfb/runs/45635/workspace/loom/index.html?seed=8&pattern=twill22&steps=24';
const presets = [
  { name: 'F_frontZ_pi2_b06', a: '-1.5708', b: '0.6' },
  { name: 'G_frontZ_pi2_b085', a: '-1.5708', b: '0.85' },
  { name: 'H_frontZ_off_b07', a: '-1.86', b: '0.72' },
  { name: 'I_backZ_pi2_b07', a: '1.5708', b: '0.7' },
  { name: 'J_frontZ_pi2_b045', a: '-1.5708', b: '0.45' },
];
(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-cam2'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  for (const p of presets) {
    await page.goto(BASE + '&a=' + p.a + '&b=' + p.b, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__loom, { timeout: 30000 });
    await new Promise(r => setTimeout(r, 2200));
    await page.screenshot({ path: path.join(__dirname, 'cam-' + p.name + '.png') });
    const cam = await page.evaluate(() => {
      const c = window.__loom.camera;
      return { alpha: +c.alpha.toFixed(2), beta: +c.beta.toFixed(2), radius: +c.radius.toFixed(1), px: +c.position.x.toFixed(1), py: +c.position.y.toFixed(1), pz: +c.position.z.toFixed(1), tz: +c.target.z.toFixed(1) };
    });
    console.log(p.name, JSON.stringify(cam));
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
