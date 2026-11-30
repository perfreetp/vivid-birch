// 冒烟测试：加载页面、执行主要交互、收集控制台错误
import { chromium } from 'playwright';

const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(4000);
console.log('loaded');
await page.screenshot({ path: 'shot-1-basin.png' });

// 点击地图中部偏上（选一条河段）
await page.mouse.click(700, 420);
await page.waitForTimeout(1200);
console.log('clicked map');
await page.screenshot({ path: 'shot-2-select.png' });

// 拖阈值滑杆（模拟分级阈值调整）
const slider = page.locator('input[type=range]').nth(3);
await slider.focus();
for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
await page.waitForTimeout(1200);
console.log('slider moved');
await page.screenshot({ path: 'shot-3-threshold.png' });

// 回退上一版
await page.locator('button', { hasText: '回退上一版' }).click({ force: true });
await page.waitForTimeout(1000);

// 切险工段视图
await page.click('text=险工段视图');
await page.waitForTimeout(800);
await page.locator('.dg').nth(2).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: 'shot-4-danger.png' });

// 缩放 + 旋转
await page.click('text=右旋');
await page.mouse.move(800, 500);
await page.mouse.wheel(0, -600);
await page.waitForTimeout(1000);
await page.screenshot({ path: 'shot-5-rotate.png' });

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'SMOKE OK - no console/page errors');
await browser.close();
process.exit(errors.length ? 1 : 0);
