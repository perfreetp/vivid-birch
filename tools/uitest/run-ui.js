/* tools/uitest/run-ui.js — 真实 Chrome 交互验证：控制台错误、演练按钮、拖拽、HUD */
const puppeteer = require('puppeteer-core');
const path = require('path');

const ROOT = 'D:\\ccfb\\runs\\45630\\workspace';
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const SHOT = (n) => path.join(ROOT, 'tools', n);

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1680,1050']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 1050, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('CONSOLE: ' + msg.text()); });
  page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scene && window.__scene.monsters.length === 4, { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 800));

  const state = () => page.evaluate(() => window.__scene.monsters.map((m) => ({
    id: m.id, name: m.name, x: +m.pos.x.toFixed(1), y: +m.pos.y.toFixed(1),
    sp: +m.speed.toFixed(1), st: m.status, gap: +m.clearance.toFixed(1),
    steer: +(m.steerDisp || 0).toFixed(1), mut: m.mutText, arr: m.arrived, pathLen: m.path.length
  })));

  console.log('初始怪兽:', JSON.stringify(await state(), null, 0));

  // ---- 路口演练 ----
  await page.click('#btnCross');
  await new Promise((r) => setTimeout(r, 4200));
  await page.screenshot({ path: SHOT('ui-cross-mid.png') });
  let minD = 999, minGap = 999, overlapFrames = 0;
  const crossLog = [];
  for (let i = 0; i < 16; i++) {
    const s = await state();
    const [b, o] = s;
    const d = Math.hypot(b.x - o.x, b.y - o.y);
    minD = Math.min(minD, d);
    minGap = Math.min(minGap, b.gap, o.gap);
    if (d < 39.9) overlapFrames++;
    if (i % 2 === 0) crossLog.push(`t~${(4.2 + i * 0.7).toFixed(1)} B(${b.x},${b.y}) ${b.st} st=${b.steer} | O(${o.x},${o.y}) ${o.st} st=${o.steer} d=${d.toFixed(0)}`);
    await new Promise((r) => setTimeout(r, 700));
  }
  await page.screenshot({ path: SHOT('ui-cross-end.png') });
  console.log('\n[路口] 最小中心距', minD.toFixed(1), '最小建筑间距', minGap.toFixed(1), '重叠采样', overlapFrames);
  console.log(crossLog.join('\n'));
  const crossHud = await page.$eval('#hud-mut', (e) => e.textContent);
  console.log('[路口] HUD 互避文本:', crossHud);

  // ---- 窄巷演练 ----
  await page.click('#btnAlley');
  await new Promise((r) => setTimeout(r, 11000));
  await page.screenshot({ path: SHOT('ui-alley.png') });
  const alley = await state();
  console.log('\n[窄巷] 11s 状态:', JSON.stringify(alley.map((m) => ({ id: m.id, x: m.x, y: m.y, st: m.st, sp: m.sp, gap: m.gap }))));
  await new Promise((r) => setTimeout(r, 12000));
  const alleyEnd = await state();
  console.log('[窄巷] 23s 终态:', JSON.stringify(alleyEnd.map((m) => ({ id: m.id, x: m.x, y: m.y, st: m.st, arr: m.arr }))));

  // ---- 重置 + 真实拖拽：把 m1 从起点拖到十字路口 ----
  await page.click('#btnReset');
  await new Promise((r) => setTimeout(r, 1200));
  const map = await page.evaluate(() => {
    const c = document.querySelector('#stage canvas');
    const r = c.getBoundingClientRect();
    const m = window.__scene.monsters[0];
    const w2c = (wx, wy) => ({ x: r.left + (wx / 1280) * r.width, y: r.top + (wy / 800) * r.height });
    return { rect: { l: r.left, t: r.top, w: r.width, h: r.height }, m0: w2c(m.pos.x, m.pos.y), cross: w2c(640, 430) };
  });
  console.log('\n[拖拽] 映射:', JSON.stringify(map));
  await page.mouse.move(map.m0.x, map.m0.y);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(
      map.m0.x + (map.cross.x - map.m0.x) * (i / steps),
      map.m0.y + (map.cross.y - map.m0.y) * (i / steps),
      { steps: 2 }
    );
    await new Promise((r) => setTimeout(r, 40));
  }
  await page.screenshot({ path: SHOT('ui-drag-aim.png') });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 2500));
  await page.screenshot({ path: SHOT('ui-drag-after.png') });
  const afterDrag = await page.evaluate(() => {
    const m = window.__scene.monsters[0];
    return { pos: { x: +m.pos.x.toFixed(0), y: +m.pos.y.toFixed(0) }, goal: m.goal, pathLen: m.path.length, status: m.status, hudGap: document.getElementById('hud-gap').textContent, hudSteer: document.getElementById('hud-steer').textContent };
  });
  console.log('[拖拽] 松开 2.5s 后:', JSON.stringify(afterDrag));

  // ---- 卡片选择 + HUD ----
  await page.click('.chip:nth-child(2)');
  await new Promise((r) => setTimeout(r, 300));
  const hudTitle = await page.$eval('#hud-title', (e) => e.textContent);
  const chipActive = await page.$eval('.chip.active .nm', (e) => e.textContent);
  console.log('[选择] HUD 标题:', hudTitle, '| 激活卡片:', chipActive);

  console.log('\n[控制台错误]', errors.length ? '\n' + errors.join('\n') : '无');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('TEST FATAL', e); process.exit(2); });
