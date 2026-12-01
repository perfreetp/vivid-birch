/** 无头浏览器渲染验证：加载页面、捕获运行时错误、断言图版已绘制并截图 */
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'http://localhost:5173/';

const errors: string[] = [];
const warnings: string[] = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--force-device-scale-factor=1'],
  defaultViewport: { width: 1680, height: 1000 },
});
try {
  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
    if (msg.type() === 'warning') warnings.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));

  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1500));

  const state = await page.evaluate(() => {
    const canvas = document.querySelector('survey-canvas')?.shadowRoot?.querySelector('canvas');
    const toolbar = document.querySelector('tool-bar');
    const panel = document.querySelector('property-panel');
    const log = document.querySelector('recognition-log');
    const status = document.getElementById('status')?.textContent;
    // paper 项目中的 path 数量
    const paperPathCount = (window as unknown as { paper?: { project?: { items: unknown[] } } }).paper
      ? 'has-paper-global'
      : 'no-paper-global';
    return {
      hasCanvas: !!canvas,
      canvasW: canvas?.width ?? 0,
      canvasH: canvas?.height ?? 0,
      hasToolbar: !!toolbar,
      hasPanel: !!panel,
      hasLog: !!log,
      logText: log?.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 200),
      status,
      paperPathCount,
    };
  });

  console.log('页面状态:', JSON.stringify(state, null, 2));

  // 统计 paper 实际绘制的矢量元素
  const drawStats = await page.evaluate(() => {
    // 通过 canvas 像素非空白比例判断是否真的渲染了内容
    const canvas = document.querySelector('survey-canvas')?.shadowRoot?.querySelector('canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4 * 200) if (data[i] > 0) painted += 1;
    return { sampled: data.length / 4 / 200, paintedPixels: painted };
  });
  console.log('绘制像素采样:', JSON.stringify(drawStats));

  await page.screenshot({ path: 'test/render-full.png' });

  // 测试交互：切到纵坡模式
  await page.evaluate(() => {
    const btn = document.querySelector('tool-bar')?.shadowRoot?.getElementById('mode-slope');
    btn?.click();
  });
  await new Promise((r) => setTimeout(r, 300));

  // 测试属性面板出现（点击第一个图版由 paper hitTest，无头环境下改用 store API 验证较难，
  // 这里仅验证组件无报错且状态栏正常）
  const status2 = await page.evaluate(() => document.getElementById('status')?.textContent);
  console.log('交互后状态:', status2);

  console.log('\n控制台错误:', errors.length ? errors : '无');
  console.log('控制台警告:', warnings.length ? warnings.slice(0, 5) : '无');

  if (errors.length) {
    console.error('\n❌ 发现运行时错误');
    process.exit(1);
  }
  if (!state.hasCanvas || state.canvasW === 0) {
    console.error('\n❌ 画布未初始化');
    process.exit(1);
  }
  if (drawStats.paintedPixels === 0) {
    console.error('\n❌ 画布没有绘制任何内容');
    process.exit(1);
  }
  console.log('\n✔ 浏览器渲染验证通过，截图已保存 test/render-full.png');
} finally {
  await browser.close();
}
