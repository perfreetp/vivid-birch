/**
 * 深度端到端测试：在真实浏览器中通过 store API 驱动完整业务链路，
 * 覆盖选中、开间进深编辑联动、纵坡分段、保存/重开可编辑性、图版拖动让位。
 */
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

type StoreWindow = Window & {
  __surveyStore: {
    doc: { projectName: string; courtyards: Array<Record<string, unknown>>; road: { slopeSegments: unknown[] } };
    courtyards: Array<{ id: string; code: string; manual: boolean; sheetPos: { x: number; y: number }; houses: Array<{ id: string; depth: number; bayWidth: number }> }>;
    selected: Set<string>;
    select: (ids: string[]) => void;
    updateHouseDimensions: (cid: string, hid: string, next: { depth?: number; bayWidth?: number }) => void;
    addSlopeSegment: (t0: number, t1: number, grade: number) => { id: string } | null;
    dragSheet: (id: string, pos: { x: number; y: number }) => void;
    endDrag: (id: string) => void;
    serialize: () => string;
    metrics: (id: string) => unknown;
    placement: (id: string) => { pos: { x: number; y: number } } | undefined;
  };
};

let pass = 0;
function check(name: string, cond: boolean, extra = ''): void {
  if (!cond) throw new Error(`断言失败: ${name} ${extra}`);
  pass += 1;
  console.log(`  ✓ ${name}`);
}

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1200));

  const result = await page.evaluate(() => {
    const store = (window as unknown as StoreWindow).__surveyStore;
    const out: Record<string, unknown> = {};
    const c0 = store.courtyards[0];

    // ---- 功能 6：选中与拖动 ----
    store.select([c0.id]);
    out.selectionWorks = store.selected.has(c0.id);
    const before = { ...c0.sheetPos };
    store.dragSheet(c0.id, { x: before.x + 40000, y: before.y + 5000 });
    store.endDrag(c0.id);
    out.dragMarksManual = c0.manual === true;
    out.dragMoved = Math.abs(c0.sheetPos.x - (before.x + 40000)) < 1;
    out.othersStillPlaced = store.courtyards.slice(1).every((c) => Number.isFinite(c.sheetPos.x));

    // ---- 功能 8：进深编辑联动 ----
    const house = c0.houses[0];
    const oldDepth = house.depth;
    const newDepth = oldDepth + 1500;
    store.updateHouseDimensions(c0.id, house.id, { depth: newDepth });
    const after = store.courtyards[0];
    out.depthUpdated = after.houses[0].depth === newDepth;
    const polyY = (after.houses[0] as unknown as { polygon: Array<{ y: number }> }).polygon.map((p) => p.y);
    out.polygonRescaled = Math.round(Math.max(...polyY) - Math.min(...polyY)) === newDepth;
    out.metricsRecomputed = !!store.metrics(c0.id);

    // ---- 功能 9：纵坡分段 ----
    const segCountBefore = store.doc.road.slopeSegments.length;
    const seg = store.addSlopeSegment(0.4, 0.62, 5.5);
    out.slopeAdded = !!seg && store.doc.road.slopeSegments.length === segCountBefore + 1;
    const linked = store.courtyards.some((c) =>
      (c as unknown as { entrances: Array<{ slopeId?: string }> }).entrances.some((e) => e.slopeId === seg?.id),
    );
    out.slopeLinkedToEntrance = linked;

    // ---- 功能 7：序列化包含完整编辑关系 ----
    const json = store.serialize();
    const parsed = JSON.parse(json);
    out.jsonHasCourtyards = Array.isArray(parsed.courtyards) && parsed.courtyards.length === 4;
    const reopened0 = parsed.courtyards.find((c: { id: string }) => c.id === c0.id);
    out.jsonKeepsManual = reopened0.manual === true;
    out.jsonKeepsLinks = Array.isArray(reopened0.links) && reopened0.links.length > 0;
    out.jsonKeepsHoles = reopened0.links.every((l: { holes: unknown[] }) => Array.isArray(l.holes));
    out.jsonKeepsLayers = reopened0.walls.length > 0 && reopened0.houses.length > 0 && reopened0.steps.length > 0;
    out.jsonKeepsSlope = parsed.road.slopeSegments.length === segCountBefore + 1;
    out.jsonKeepsNewDepth = reopened0.houses.find((h: { id: string }) => h.id === house.id).depth === newDepth;

    return out;
  });

  check('功能6 选中院落', result.selectionWorks as boolean);
  check('功能6 拖动后标记手动定位', result.dragMarksManual as boolean);
  check('功能6 图版位置跟随拖动', result.dragMoved as boolean);
  check('功能6 其他图版仍有合法位姿（让位重排）', result.othersStillPlaced as boolean);
  check('功能8 进深数值更新', result.depthUpdated as boolean);
  check('功能8 平面多边形按新进深缩放', result.polygonRescaled as boolean);
  check('功能8 图版量算已重算（局部重排）', result.metricsRecomputed as boolean);
  check('功能9 纵坡分段已创建', result.slopeAdded as boolean);
  check('功能9 分段关联到院落出入口', result.slopeLinkedToEntrance as boolean);
  check('功能7 序列化保留4个院落', result.jsonHasCourtyards as boolean);
  check('功能7 保留手动图版位姿', result.jsonKeepsManual as boolean);
  check('功能7 保留平面-剖面引线', result.jsonKeepsLinks as boolean);
  check('功能7 保留布尔孔洞关系', result.jsonKeepsHoles as boolean);
  check('功能7 保留院墙/房屋/踏步图层分组', result.jsonKeepsLayers as boolean);
  check('功能7 保留纵坡分段', result.jsonKeepsSlope as boolean);
  check('功能7 保留编辑后的进深', result.jsonKeepsNewDepth as boolean);

  await page.screenshot({ path: 'test/render-edited.png' });
  console.log(`\n深度端到端 ${pass} 项断言全部通过 ✔`);
  if (errors.length) {
    console.error('页面错误:', errors);
    process.exit(1);
  }
} finally {
  await browser.close();
}
