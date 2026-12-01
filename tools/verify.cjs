/* 最终布局校验：node tools/verify.cjs */
const G = require('../js/geometry.js');
const L = require('../js/layout.js');

// 1) 楼体 footprint 重叠检查
let overlap = 0;
for (let i = 0; i < L.buildings.length; i++) for (let j = i + 1; j < L.buildings.length; j++) {
  const a = L.buildings[i], b = L.buildings[j];
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  if (ox > 0.01 && oz > 0.01) { console.log(`OVERLAP ${a.id} vs ${b.id}: dx=${ox.toFixed(1)} dz=${oz.toFixed(1)}`); overlap++; }
}
// 塔吊盒与楼重叠
for (const cb of L.crane.boxes) for (const b of L.buildings) {
  const ox = Math.min(cb.x1, b.x1) - Math.max(cb.x0, b.x0);
  const oy = Math.min(cb.y1, b.h) - Math.max(cb.y0, 0);
  const oz = Math.min(cb.z1, b.z1) - Math.max(cb.z0, b.z0);
  if (ox > 0.01 && oy > 0.01 && oz > 0.01) console.log(`CRANE OVERLAP ${cb.name} vs ${b.id}`);
}
console.log(overlap === 0 ? 'footprint 重叠检查通过' : `发现 ${overlap} 处重叠`);

// 2) 关键楼顶的合并遮挡时段
function reportPoint(label, P, excludeId) {
  const res = G.analyzeRoofPoint(P, L, { excludeId });
  console.log(`\n===== ${label} P=(${P.x},${P.y},${P.z}) =====`);
  const effMerged = G.mergeIntervals(res.effective.map((iv) => ({ start: iv.start, end: iv.end })), 0.05);
  // 综合区间需要带块名：直接对原始 effective 按块合并展示
  for (const pp of res.perPiece) {
    const m = G.mergeIntervals(pp.intervals, 0.06);
    if (m.length) console.log(`  ${pp.name.padEnd(6)} ` + m.map((iv) => `${G.fmtClock(iv.start)}~${G.fmtClock(iv.end)}`).join('  '));
  }
  // 当前时刻状态
  for (const t of [L.initialTime, 9.0, 15.0]) {
    const s = G.solarPosition(L.latDeg, L.dayOfYear, t);
    let best = null, bestT = Infinity;
    for (const pc of L.pieces) {
      if (pc.id === excludeId) continue;
      const hit = G.rayPiece(P, s.u, pc, L);
      if (hit !== null && hit < bestT) { bestT = hit; best = pc.name; }
    }
    console.log(`  当前 ${G.fmtClock(t)} h=${s.hDeg.toFixed(1)} az=${s.azDeg.toFixed(1)} -> ${best ? '被「' + best + '」遮挡 (t=' + bestT.toFixed(1) + ')' : '日照中'}`);
  }
}
reportPoint('默认选中 · 西角楼屋顶观察点', L.defaultSelection, 'b8');
const b9 = L.buildings.find((b) => b.id === 'b9');
reportPoint('东角楼屋顶中心', { x: (b9.x0 + b9.x1) / 2, y: b9.h, z: (b9.z0 + b9.z1) / 2 }, 'b9');
const b3 = L.buildings.find((b) => b.id === 'b3');
reportPoint('西北高塔屋顶中心', { x: (b3.x0 + b3.x1) / 2, y: b3.h, z: (b3.z0 + b3.z1) / 2 }, 'b3');
const b5 = L.buildings.find((b) => b.id === 'b5');
reportPoint('东北高塔屋顶中心', { x: (b5.x0 + b5.x1) / 2, y: b5.h, z: (b5.z0 + b5.z1) / 2 }, 'b5');

// 3) 预置时刻【可见面】阴影落点
for (const p of L.presets) {
  const s = G.solarPosition(L.latDeg, L.dayOfYear, p.time);
  const sh = G.computeShadowWorld(L, s);
  console.log(`\n===== 阴影可见面 ${p.label} ${p.clock} (h=${s.hDeg.toFixed(1)} az=${s.azDeg.toFixed(1)}) =====`);
  for (const dc of sh.decals) {
    if (!dc.receiverId.endsWith(':z0') && !dc.receiverId.endsWith(':x1') && !dc.receiverId.endsWith(':roof')) continue;
    let area = 0;
    for (const poly of dc.polys) {
      // 投影到该面的二维坐标粗略面积（用收面局部轴）
      const rec = G.buildReceivers(L).find((r) => r.id === dc.receiverId);
      const loc = poly.map((q) => rec.toLocal(q));
      for (let i = 0; i < loc.length; i++) {
        const a = loc[i], b = loc[(i + 1) % loc.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      area = Math.abs(area) / 2;
    }
    console.log(`  ${dc.receiverId.padEnd(9)} ${dc.face.padEnd(4)} 子多边形=${String(dc.polys.length).padStart(2)} 阴影面积≈${area.toFixed(0)} 单位²`);
  }
  const r = G.monsterShadowReadout(L, s);
  console.log(`  怪兽影长读数 L=${r.length.toFixed(1)} (${r.multiplier.toFixed(2)}x H=${r.topY})`);
}

// 4) 相机
for (const [W, H, name] of [[1280, 800, '主画布'], [400, 230, '对照小画布']]) {
  const cam = G.fitCamera(L, W, H);
  console.log(`\n相机 ${name} ${W}x${H}: K=${cam.K.toFixed(3)} CX=${cam.CX.toFixed(0)} CY=${cam.CY.toFixed(0)}`);
}
