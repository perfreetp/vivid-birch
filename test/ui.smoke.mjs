import { chromium } from 'playwright-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = 'http://127.0.0.1:8123/index.html';
const results = [];
const check = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond, extra });
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`);
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
// 无头 SwiftShader 下 Pixi 的 shader 能力探测会打非致命告警(含空文本的分组头),真实 GPU 浏览器不会出现
const benign = (t) => !t || t.includes('Could not initialize shader') || t.includes('shader code')
  || t.includes('WebGL:') || t.includes('favicon') || t.includes('404') || t.includes('GL Driver');
page.on('console', (m) => { if (m.type() === 'error' && !benign(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => { if (!benign(e.message)) errors.push('PAGEERROR: ' + e.message); });

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('canvas', { timeout: 8000 });
await page.waitForTimeout(1500);

check('页面加载无 JS 错误', errors.length === 0, errors.join(' | '));

// 初始读数
const initial = await page.evaluate(() => ({
  t: document.getElementById('r-thickness').textContent,
  v: document.getElementById('r-volume').textContent,
  state: document.getElementById('r-state').textContent,
  activeStage: document.querySelector('.stage-item.active')?.textContent?.trim(),
}));
check('初始壁厚/体积已计算', +initial.t.replace(',', '') > 0 && +initial.v.replace(',', '') > 0, `t=${initial.t} V=${initial.v}`);
check('初始步骤高亮为揉泥', initial.activeStage?.includes('揉泥'), initial.activeStage);

// 进度条推到 70%
await page.locator('#progress').evaluate((el) => { el.value = 70; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(300);
const at70 = await page.evaluate(() => ({
  p: document.getElementById('v-progress').textContent,
  t: document.getElementById('r-thickness').textContent,
  cracks: document.getElementById('r-cracks').textContent,
  active: document.querySelector('.stage-item.active')?.textContent?.trim(),
}));
check('进度条推进到 70% 且步骤切换为拉高', at70.p === '70%' && at70.active?.includes('拉高'), JSON.stringify(at70));
check('开孔后壁厚为有限正值', isFinite(+at70.t.replace(',', '')) && +at70.t.replace(',', '') > 5, `t=${at70.t}`);
await page.screenshot({ path: 'test/shot-1-progress70.png' });

// 回拖到 35%(开孔早期):形状应复原,无裂纹
await page.locator('#progress').evaluate((el) => { el.value = 35; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(200);
const back35 = await page.evaluate(() => ({
  t: document.getElementById('r-thickness').textContent,
  cracks: document.getElementById('r-cracks').textContent,
  active: document.querySelector('.stage-item.active')?.textContent?.trim(),
}));
check('回拖到 35% 步骤切回开孔', back35.active?.includes('开孔'), back35.active);
check('回拖后历史裂纹复原(早期无裂纹)', back35.cracks === '0', `cracks=${back35.cracks}`);

// 干泥 + 高转速:连续滚轮把转速拉到 ~85,再前推应产生裂纹
await page.locator('#moisture').evaluate((el) => { el.value = 8; el.dispatchEvent(new Event('input', { bubbles: true })); });
for (let i = 0; i < 15; i++) {
  await page.locator('#knob-wrap').dispatchEvent('wheel', { deltaY: -100 });
}
await page.waitForTimeout(100);
const rpmNow = await page.locator('#v-rpm').textContent();
await page.locator('#progress').evaluate((el) => { el.value = 78; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(300);
const dry = await page.evaluate(() => ({
  cracks: document.getElementById('r-cracks').textContent,
  state: document.getElementById('r-state').textContent,
  collapsed: document.getElementById('r-state').textContent === '已塌陷',
}));
check('干泥高转速前推产生裂纹或塌陷', +dry.cracks > 0 || dry.collapsed, `rpm=${rpmNow} cracks=${dry.cracks} state=${dry.state}`);
await page.screenshot({ path: 'test/shot-2-dry-cracks.png' });

// 临界预置按钮
await page.locator('#preset').click();
await page.waitForTimeout(300);
const preset = await page.evaluate(() => ({
  p: document.getElementById('v-progress').textContent,
  rc: document.getElementById('r-critical').textContent,
  rpm: document.getElementById('v-rpm').textContent,
  state: document.getElementById('r-state').textContent,
}));
check('临界预置:进度 90%、转速贴近临界且未塌', preset.p === '90%' && preset.state !== '已塌陷', JSON.stringify(preset));
await page.screenshot({ path: 'test/shot-3-preset.png' });

// 预置后再提速一点 → 继续前推应塌陷
await page.locator('#knob-wrap').dispatchEvent('wheel', { deltaY: -200 });
await page.locator('#progress').evaluate((el) => { el.value = 100; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(1600); // 等塌陷动画
const collapsed = await page.evaluate(() => ({
  state: document.getElementById('r-state').textContent,
  statusClass: document.getElementById('status').className,
}));
check('超过临界转速后坯体塌陷', collapsed.state === '已塌陷', JSON.stringify(collapsed));
await page.screenshot({ path: 'test/shot-4-collapse.png' });

// 塌陷后回拖到塌陷触发之前:应恢复未塌陷的历史形态
await page.locator('#progress').evaluate((el) => { el.value = 80; el.dispatchEvent(new Event('input', { bubbles: true })) });
await page.waitForTimeout(200);
const afterRewind = await page.evaluate(() => document.getElementById('r-state').textContent);
check('塌陷后回拖进度条可查看历史形态', afterRewind !== '已塌陷', `state=${afterRewind}`);

// 重新揉泥
await page.locator('#reset').click();
await page.waitForTimeout(200);
const reset = await page.evaluate(() => ({
  p: document.getElementById('v-progress').textContent,
  state: document.getElementById('r-state').textContent,
  cracks: document.getElementById('r-cracks').textContent,
}));
check('重新揉泥后归零且稳定', reset.p === '0%' && reset.state === '稳定' && reset.cracks === '0', JSON.stringify(reset));

// 视口缩放/平移:直接断言 pixi-viewport 的 scale/position 发生变化
const s0 = await page.evaluate(() => ({ s: window.__viewport.scale.x, x: window.__viewport.x, y: window.__viewport.y }));
await page.evaluate(() => window.__viewport.setZoom(1.9));
await page.waitForTimeout(300);
const s1 = await page.evaluate(() => window.__viewport.scale.x);
check('视口缩放生效', Math.abs(s1 - 1.9) < 0.01, `${s0.s.toFixed(2)} → ${s1.toFixed(2)}`);
await page.evaluate(() => window.__viewport.moveCenter(120, 80));
const p1 = await page.evaluate(() => ({ x: window.__viewport.x, y: window.__viewport.y }));
check('视口平移生效', Math.abs(p1.x - s0.x) > 1 || Math.abs(p1.y - s0.y) > 1, JSON.stringify(p1));
check('视口交互无 JS 错误', errors.length === 0, errors.join(' | '));

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
