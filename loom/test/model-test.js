// 模型逻辑测试：node test/model-test.js
const assert = require('assert');
const { WeaveModel, PRESETS } = require('../js/weave-model.js');

let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }

console.log('1) 密度 → 间距/纱数');
ok('经纱数由经密换算', () => {
  const m = new WeaveModel({ widthCm: 14, warpDensity: 28 });
  assert.strictEqual(m.warpCount, Math.round(14 * 28 / 10) + 1); // 40
  assert.ok(Math.abs(m.warpSpacing - 14 / 39) < 1e-9);
});
ok('打纬力改变纬距：力越大间距越小，0.5 附近≈名义纬距', () => {
  const m = new WeaveModel({ weftDensity: 24 });
  const nom = 10 / 24;
  assert.ok(m.pitchForForce(1) < m.pitchForForce(0.5));
  assert.ok(m.pitchForForce(0) > nom);
  assert.ok(Math.abs(m.pitchForForce(0.5) - nom * (1.35 - 0.35)) < 1e-9);
});

console.log('2) 平纹起步：棋盘交替');
ok('平纹第 0 纬 row[i] = (i%2===0)', () => {
  const m = new WeaveModel();
  m.resetToPlain(1);
  const p0 = m.picks[0];
  for (let i = 0; i < m.warpCount; i++) assert.strictEqual(p0.row[i], i % 2 === 0);
});
ok('平纹相邻纬关系翻转', () => {
  const m = new WeaveModel();
  m.resetToPlain(2);
  const a = m.picks[0].row, b = m.picks[1].row;
  for (let i = 0; i < m.warpCount; i++) assert.strictEqual(b[i], !a[i]);
});

console.log('3) 切 2/2 斜纹后，后续纬按斜纹矩阵且斜线逐纬平移');
ok('斜纹行模式正确且每纬 +1 平移', () => {
  const m = new WeaveModel();
  m.resetToPlain(8);                 // 8 纬平纹
  m.selectPreset('twill22');         // 第 9 纬（index 8）起用斜纹
  for (let k = 0; k < 4; k++) m.addPick();
  const tw = PRESETS.twill22.matrix;
  for (let k = 0; k < 4; k++) {
    const pk = m.picks[8 + k];
    const r = (8 + k) % 4;           // addPick 用绝对纬号取循环行
    for (let i = 0; i < m.warpCount; i++) {
      assert.strictEqual(pk.row[i], !!tw[r][i % 4], `pick ${8+k} warp ${i}`);
    }
  }
  // 斜线：第 8 纬经组织点在 i%4∈{0,1}；第 9 纬在 {1,2} → 沿 +X 长出
  const row8 = m.picks[8].row, row9 = m.picks[9].row;
  assert.ok(row8[0] && row8[1] && !row8[2] && !row8[3]);
  assert.ok(!row9[0] && row9[1] && row9[2] && !row9[3]);
});

console.log('4) 已织部分保留原样（改循环不改旧快照）');
ok('改循环后旧纬 row 与 cycleSig 不变', () => {
  const m = new WeaveModel();
  m.resetToPlain(6);
  const oldRows = m.picks.map(p => p.row.slice());
  const oldSigs = m.picks.map(p => p.cycleSig);
  m.selectPreset('twill31');
  m.addPick();
  m.toggleCell(0, 0);                // 再手动改循环
  m.addPick();
  for (let p = 0; p < 6; p++) {
    assert.deepStrictEqual(m.picks[p].row, oldRows[p]);
    assert.strictEqual(m.picks[p].cycleSig, oldSigs[p]);
  }
  assert.strictEqual(m.picks[6].cycleName, '3/1 斜纹');
  assert.strictEqual(m.picks[7].cycleName, '自定义组织');
});

console.log('5) 边界检测与读数');
ok('平纹→斜纹产生 solid 边界，位置在第 9 纬 z', () => {
  const m = new WeaveModel({ beatForce: 0.8 });
  m.resetToPlain(8);
  m.selectPreset('twill22');
  m.addPick(); // index 8 斜纹第一纬
  const b = m.boundaries();
  const solid = b.find(x => x.kind === 'solid');
  assert.ok(solid, '应有 solid 边界');
  assert.strictEqual(solid.pickIndex, 8);
  assert.ok(Math.abs(solid.z - m.picks[8].z) < 1e-9);
  assert.ok(b.every(x => x.kind === 'solid'), '已织入新循环后不应再有 pending');
});
ok('改循环但尚未打纬 → pending 预告在预测下一纬位置', () => {
  const m = new WeaveModel();
  m.resetToPlain(8);
  m.selectPreset('twill22');
  const b = m.boundaries();
  const pend = b.find(x => x.kind === 'pending');
  assert.ok(pend);
  const expectedZ = m.picks[7].z - m.currentPitch;
  assert.ok(Math.abs(pend.z - expectedZ) < 1e-9);
});
ok('统计：纬号/长度/交织点数', () => {
  const m = new WeaveModel({ warpDensity: 28, weftDensity: 24, beatForce: 0.8 });
  m.resetToPlain(10);
  assert.strictEqual(m.pickCount, 10);
  assert.strictEqual(m.intersectionCount, 10 * m.warpCount);
  const L = -m.picks[9].z;
  assert.ok(Math.abs(m.wovenLength - L) < 1e-9);
  assert.ok(L > 0);
});
ok('hitTest / crossing 往返一致', () => {
  const m = new WeaveModel();
  m.resetToPlain(5);
  const info = m.hitTest(m.warpX(7), m.picks[3].z);
  assert.strictEqual(info.warpIndex, 7);
  assert.strictEqual(info.pickIndex, 3);
  assert.strictEqual(info.warpOver, m.picks[3].row[7]);
});
ok('退回一纬', () => {
  const m = new WeaveModel();
  m.resetToPlain(4);
  const removed = m.undoPick();
  assert.ok(removed);
  assert.strictEqual(m.pickCount, 3);
});
ok('maxPicks 上限', () => {
  const m = new WeaveModel({ maxPicks: 3 });
  assert.ok(m.addPick()); assert.ok(m.addPick()); assert.ok(m.addPick());
  assert.strictEqual(m.addPick(), null);
});

console.log('\n全部通过：' + passed + ' 组断言');
