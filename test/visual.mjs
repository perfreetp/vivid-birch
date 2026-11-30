import { chromium } from 'playwright-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
await page.goto('http://127.0.0.1:8123/index.html', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const setP = async (v) => page.locator('#progress').evaluate((el, val) => {
  el.value = val; el.dispatchEvent(new Event('input', { bubbles: true }));
}, v);

for (const [name, p] of [['a-initial', 5], ['b-centering', 25], ['c-opening', 45], ['d-pulling', 65], ['e-necking', 95]]) {
  await setP(p);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `test/vis-${name}.png` });
}
await browser.close();
console.log('captured');
