/**
 * 逻辑冒烟测试（node 直接运行，不依赖 DOM）：
 * 覆盖功能 1/2/4/5/7/8/9 的纯数据与算法路径。
 */
import assert from 'node:assert/strict';
import { importBundle, reopenDocument } from '../src/io/import.js';
import { buildSampleBundle, linkSectionsToHouses } from '../src/data/sample.js';
import { DocStore } from '../src/core/store.js';
import { recognizeLayer } from '../src/layer/recognize.js';
import { cutLeaderHoles, dimensionLineEnds } from '../src/layout/dimension.js';
import { obbOverlap } from '../src/layout/band.js';
import { v } from '../src/core/geometry.js';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

// ---- 功能 1：图层自动识别 ----
test('功能1 图层关键词识别（院墙/房屋/踏步/未知）', () => {
  assert.equal(recognizeLayer('院墙-外墙'), 'wall');
  assert.equal(recognizeLayer('围墙'), 'wall');
  assert.equal(recognizeLayer('房屋图层'), 'house');
  assert.equal(recognizeLayer('正房'), 'house');
  assert.equal(recognizeLayer('踏步石阶'), 'step');
  assert.equal(recognizeLayer('台阶'), 'step');
  assert.equal(recognizeLayer('院落出入口'), 'entrance');
  assert.equal(recognizeLayer('大门'), 'entrance');
  assert.equal(recognizeLayer('剖切线'), 'section');
  assert.equal(recognizeLayer('随机图层'), 'unknown');
  // 优先级：剖切/出入口 > 踏步 > 房屋 > 院墙
  assert.equal(recognizeLayer('院墙踏步'), 'step');
});

test('功能1 导入后按院落分组并生成语义对象', () => {
  const doc = importBundle(buildSampleBundle());
  assert.equal(doc.courtyards.length, 4);
  for (const c of doc.courtyards) {
    assert.ok(c.walls.length >= 1, `${c.code} 应识别出院墙`);
    assert.ok(c.houses.length >= 1, `${c.code} 应识别出房屋`);
    assert.ok(c.steps.length >= 1, `${c.code} 应识别出踏步`);
    assert.ok(c.entrances.length === 1, `${c.code} 应有一个出入口`);
    assert.ok(c.sectionLines.length === 1, `${c.code} 应有剖切线`);
    assert.ok(c.dimensions.length >= 3, `${c.code} 应自动生成尺寸`);
  }
  assert.ok(doc.recognitionLog.some((r) => r.mappedTo === 'wall'));
  assert.ok(doc.recognitionLog.some((r) => r.mappedTo === 'entrance'), '出入口图层应被识别');
  assert.ok(doc.recognitionLog.some((r) => r.mappedTo === 'section'), '剖切线图层应被识别');
  assert.ok(!doc.recognitionLog.some((r) => r.mappedTo === 'unknown'), '示例数据不应有未识别图层');
});

// ---- 功能 2：带状布局 ----
test('功能2 沿村道展开的带状布局与碰撞松弛', () => {
  const doc = importBundle(buildSampleBundle());
  linkSectionsToHouses(doc.courtyards);
  const store = new DocStore(doc);
  const positions = doc.courtyards.map((c) => c.sheetPos);
  // 每个图版都有位姿
  for (const p of positions) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  // 沿带排列：x 方向总体递增（道路主轴为 x）
  const xs = positions.map((p) => p.x);
  let increasing = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i] > xs[i - 1]) increasing += 1;
  assert.ok(increasing >= 2, '多数图版应沿道路 x 方向展开');

  // OBB 不重叠（松弛后）
  const placements = [...store.snapshot.placements.values()];
  let overlapCount = 0;
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      if (obbOverlap(placements[i], placements[j])) overlapCount += 1;
    }
  }
  assert.equal(overlapCount, 0, '松弛后图版不应重叠');
});

// ---- 功能 3：出入口旋转角 ----
test('功能3 出入口符号角度跟随院墙走向', () => {
  const doc = importBundle(buildSampleBundle());
  for (const c of doc.courtyards) {
    for (const e of c.entrances) {
      assert.ok(typeof e.wallAngle === 'number');
      // 示例出入口在南墙（x 走向），角度接近 0
      assert.ok(Math.abs(e.wallAngle) < 1e-6);
    }
  }
});

// ---- 功能 4：剖面高程对齐与引线 ----
test('功能4 全部院落剖面使用统一高程基准且生成引线', () => {
  const doc = importBundle(buildSampleBundle());
  const store = new DocStore(doc);
  const datum = store.snapshot.datumZ;
  assert.equal(datum, 0, '示例最低室外地坪为 0');
  for (const c of doc.courtyards) {
    assert.ok(c.links.length === c.sectionLines.length);
    for (const link of c.links) {
      assert.ok(link.to.y > 0, '引线终点应指向剖面图框');
    }
  }
});

// ---- 功能 5：尺寸外移与布尔挖孔 ----
test('功能5 窄院尺寸自动外移到院墙之外', () => {
  const doc = importBundle(buildSampleBundle());
  const narrow = doc.courtyards.find((c) => c.code === 'Y02')!;
  const normal = doc.courtyards.find((c) => c.code === 'Y01')!;
  const overallN = narrow.dimensions.find((d) => d.orientation === 'vertical' && d.from.x === 0)!;
  const overallR = normal.dimensions.find((d) => d.orientation === 'vertical' && d.from.x === 0)!;
  const rN = dimensionLineEnds(overallN, narrow);
  const rR = dimensionLineEnds(overallR, normal);

  // 两个院落的总尺寸都因贴边（净距0）触发外移，偏移量越过各自院墙进深
  assert.ok(rN.offset > 7000, `窄院偏移(${rN.offset})应越过其进深 7000`);
  assert.ok(rR.offset > 11000, `普通院落偏移(${rR.offset})应越过其进深 11000`);
  // 尺寸线端点确实位于院墙外边界之外（外移方向为 x 负）
  assert.ok(rN.p1.x < 0, '窄院尺寸线应在院墙外');
  assert.ok(rR.p1.x < 0, '普通院落尺寸线应在院墙外');
  // 进深大的院落外移距离更大
  assert.ok(rR.offset > rN.offset);
});

test('功能5 引线穿过房屋面时布尔挖孔', () => {
  // 构造一个方块障碍，引线从一侧穿到另一侧
  const square = [v(0, 0), v(1000, 0), v(1000, 1000), v(0, 1000)];
  const cut = cutLeaderHoles(v(-500, 500), v(1500, 500), [square]);
  assert.ok(cut.active, '应检测到孔洞');
  assert.equal(cut.holes.length, 1);
  assert.equal(cut.visibleSegments.length, 2, '孔洞两侧各一段可见线');
  // 不穿过时无孔洞
  const miss = cutLeaderHoles(v(-500, 1500), v(1500, 1500), [square]);
  assert.equal(miss.active, false);
  assert.equal(miss.visibleSegments.length, 1);
});

// ---- 功能 6：拖动与让位 ----
test('功能6 拖动图版后标记手动，其他图版重新让位', () => {
  const doc = importBundle(buildSampleBundle());
  const store = new DocStore(doc);
  const target = doc.courtyards[0];
  const before = { ...target.sheetPos };
  store.dragSheet(target.id, v(before.x + 50000, before.y + 8000));
  store.endDrag(target.id);
  assert.equal(target.manual, true);
  assert.ok(Math.abs(target.sheetPos.x - (before.x + 50000)) < 1);
  // 其他图版仍有合法位姿
  for (const c of doc.courtyards.slice(1)) {
    assert.ok(Number.isFinite(c.sheetPos.x));
  }
});

// ---- 功能 7：保存/重开保持编辑关系 ----
test('功能7 序列化重开后图层/引线/孔洞关系完整', () => {
  const doc = importBundle(buildSampleBundle());
  const store = new DocStore(doc);
  // 制造一些孔洞
  const c0 = doc.courtyards[0];
  const json = JSON.parse(store.serialize());
  const reopened = reopenDocument(json);
  assert.equal(reopened.courtyards.length, 4);
  const rc = reopened.courtyards.find((c) => c.id === c0.id)!;
  assert.equal(rc.walls.length, c0.walls.length);
  assert.equal(rc.links.length, c0.links.length);
  assert.deepEqual(
    rc.links.map((l) => l.holes.length),
    c0.links.map((l) => l.holes.length),
  );
  assert.ok(rc.manual !== undefined);
});

// ---- 功能 8：开间进深联动 ----
test('功能8 修改进深后轮廓/尺寸/剖面同步并局部重排', () => {
  const doc = importBundle(buildSampleBundle());
  linkSectionsToHouses(doc.courtyards);
  const store = new DocStore(doc);
  const c = doc.courtyards[0];
  const house = c.houses[0];
  const oldDepth = house.depth;
  const newDepth = oldDepth + 1200;
  store.updateHouseDimensions(c.id, house.id, { depth: newDepth });
  assert.equal(house.depth, newDepth);
  const dim = c.dimensions.find((d) => d.linkedHouseId === house.id && d.linkedAxis === 'depth')!;
  assert.equal(dim.text, String(newDepth));
  // 多边形 y 方向跨度等于新进深
  const ys = house.polygon.map((p) => p.y);
  assert.equal(Math.round(Math.max(...ys) - Math.min(...ys)), newDepth);
  // 剖面关联尺寸同步
  const secDim = c.sections[0].dimensions.find((d) => d.linkedHouseId === house.id);
  assert.ok(secDim, '剖面应有关联尺寸');
  assert.equal(secDim!.text, String(newDepth));
  // 量算已重算
  assert.ok(store.metrics(c.id));
});

// ---- 功能 9：纵坡分段 ----
test('功能9 拉出纵坡分段并关联到对应院落出入口', () => {
  const doc = importBundle(buildSampleBundle());
  const store = new DocStore(doc);
  const before = doc.road.slopeSegments.length;
  const seg = store.addSlopeSegment(0.3, 0.5, 5.5);
  assert.ok(seg);
  assert.equal(doc.road.slopeSegments.length, before + 1);
  assert.ok(seg.rise !== 0 || seg.grade === 5.5);
  // 应有出入口被关联
  const linked = doc.courtyards.some((c) => c.entrances.some((e) => e.slopeId === seg!.id));
  assert.ok(linked, '分段应关联到某院落出入口');
  // 改坡度
  store.changeSlopeGrade(seg!.id, -3.2);
  assert.equal(doc.road.slopeSegments.find((s) => s.id === seg!.id)!.grade, -3.2);
});

console.log(`\n全部 ${passed} 项冒烟测试通过 ✔`);
