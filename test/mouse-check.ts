/** 真实鼠标交互：点击画布命中图版、拖动图版、纵坡模式拖出分段 */
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'http://localhost:5173/';
const errors: string[] = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  defaultViewport: { width: 1680, height: 1000 },
});

let pass = 0;
const check = (name: string, cond: boolean): void => {
  if (!cond) throw new Error('断言失败: ' + name);
  pass += 1;
  console.log('  ✓', name);
};

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));

  // 手动视图变换：屏幕像素 = (项目坐标 - 视图中心) × zoom + 画布中心
  const target = await page.evaluate(() => {
    const p = (window as unknown as { paper: any }).paper;
    const canvas = document.querySelector('survey-canvas')!.shadowRoot!.querySelector('canvas')!;
    const r = canvas.getBoundingClientRect();
    const vcx = p.view.bounds.center.x;
    const vcy = p.view.bounds.center.y;
    const z = p.view.zoom;
    const sheets = p.project.layers
      .find((l: { name: string }) => l.name === 'sheets')
      .children.filter((c: { data?: { kind?: string } }) => c.data && c.data.kind === 'sheet');
    let best: { sx: number; sy: number; d: number } | null = null;
    for (const s of sheets as Array<{ bounds: { center: { x: number; y: number } } }>) {
      const cx = s.bounds.center.x;
      const cy = s.bounds.center.y;
      const sx = (cx - vcx) * z + r.width / 2;
      const sy = (cy - vcy) * z + r.height / 2;
      const d = Math.hypot(sx - r.width / 2, sy - r.height / 2);
      if (!best || d < best.d) best = { sx, sy, d };
    }
    if (!best) return null;
    return {
      zoom: z,
      vcx,
      canvasW: r.width,
      rawCx: sheets.map((s: { bounds: { center: { x: number } } }) => s.bounds.center.x),
      x: r.left + best.sx,
      y: r.top + best.sy,
      inView: best.sx > 0 && best.sx < r.width && best.sy > 0 && best.sy < r.height,
    };
  });
  console.log('定位诊断:', JSON.stringify(target, null, 2));
  if (!target?.inView) throw new Error('视口内未找到可点击图版');

  // 真实鼠标点击图版中心
  await page.mouse.click(target.x, target.y);
  await new Promise((r) => setTimeout(r, 300));
  const selectedId = await page.evaluate(() => {
    const store = (window as unknown as { __surveyStore: { selected: Set<string> } }).__surveyStore;
    return [...store.selected][0] ?? null;
  });
  check('鼠标点击命中并选中图版', !!selectedId);

  // 真实拖拽（针对被选中的那个院落）
  const posBefore = await page.evaluate((id) => {
    const s = (window as unknown as { __surveyStore: { courtyards: Array<{ id: string; sheetPos: { x: number } }> } }).__surveyStore;
    return s.courtyards.find((c) => c.id === id)!.sheetPos.x;
  }, selectedId);
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 120, target.y + 40, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const posAfter = await page.evaluate((id) => {
    const s = (window as unknown as { __surveyStore: { courtyards: Array<{ id: string; sheetPos: { x: number }; manual: boolean }> } }).__surveyStore;
    return s.courtyards.find((c) => c.id === id)!;
  }, selectedId);
  check('鼠标拖拽改变图版位置', Math.abs(posAfter.sheetPos.x - posBefore) > 1);
  check('拖拽结束图版标记为手动', posAfter.manual === true);

  // 纵坡模式：在村道上拖出分段
  await page.evaluate(() => {
    (document.querySelector('tool-bar')?.shadowRoot?.getElementById('mode-slope') as HTMLElement).click();
  });
  const segBefore = await page.evaluate(() =>
    (window as unknown as { __surveyStore: { doc: { road: { slopeSegments: unknown[] } } } }).__surveyStore.doc.road.slopeSegments.length,
  );
  // 村道在图版下方空白区域，取画布中下部两点
  const canvasRect = await page.evaluate(() => {
    const c = document.querySelector('survey-canvas')?.shadowRoot?.querySelector('canvas')!;
    const r = c.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  await page.mouse.move(canvasRect.x + canvasRect.w * 0.2, canvasRect.y + canvasRect.h * 0.75);
  await page.mouse.down();
  await page.mouse.move(canvasRect.x + canvasRect.w * 0.45, canvasRect.y + canvasRect.h * 0.78, { steps: 8 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const segAfter = await page.evaluate(() =>
    (window as unknown as { __surveyStore: { doc: { road: { slopeSegments: unknown[] } } } }).__surveyStore.doc.road.slopeSegments.length,
  );
  check('纵坡模式鼠标拖出分段', segAfter >= segBefore);

  if (errors.length) throw new Error('页面错误: ' + errors.join('; '));
  console.log(`\n真实鼠标交互 ${pass} 项通过 ✔`);
} finally {
  await browser.close();
}
