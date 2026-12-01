/* 调参/校验脚本：用页面同款 geometry.js + layout.js 数值验证布局。
 * 运行：node tools/tune.cjs
 */
const G = require('../js/geometry.js');
const L = require('../js/layout.js');

const line = (s) => console.log(s);
line('=== 太阳位置（纬度 ' + L.latDeg + ', day ' + L.dayOfYear + '）===');
for (const t of [7.1, 8.0, 8.5, 9.0, 10.0, 12.0, 14.0, 15.0, 15.5, 16.0, 16.8]) {
  const s = G.solarPosition(L.latDeg, L.dayOfYear, t);
  line(`t=${G.fmtClock(t)}  h=${s.hDeg.toFixed(2).padStart(6)}°  az=${s.azDeg.toFixed(2).padStart(6)}° (${G.compassLabel(s.azDeg)})  u=(${s.u.x.toFixed(3)},${s.u.y.toFixed(3)},${s.u.z.toFixed(3)})`);
}
const noon = G.solarPosition(L.latDeg, L.dayOfYear, 12);
const rise = G.solarPosition(L.latDeg, L.dayOfYear, 7);
line(`日出≈${G.fmtClock(rise.sunrise)} 日落≈${G.fmtClock(rise.sunset)} 正午高度=${noon.hDeg.toFixed(2)}°`);

line('\n=== 预置时刻怪兽影长 ===');
for (const p of L.presets) {
  const s = G.solarPosition(L.latDeg, L.dayOfYear, p.time);
  const r = G.monsterShadowReadout(L, s);
  line(`${p.label} ${p.clock}: h=${s.hDeg.toFixed(2)}° az=${s.azDeg.toFixed(1)}° 影长 L=${r.length.toFixed(1)} 单位 (=${r.multiplier.toFixed(2)}×身高${r.topY}) 影端=(${r.end.x.toFixed(1)}, ${r.end.z.toFixed(1)})`);
}

line('\n=== 各楼顶中心全天遮挡分析（综合有效时段）===');
for (const b of L.buildings) {
  const P = { x: (b.x0 + b.x1) / 2, y: b.h, z: (b.z0 + b.z1) / 2 };
  const res = G.analyzeRoofPoint(P, L, { excludeId: b.id });
  const eff = res.effective.map((iv) => `${G.fmtClock(iv.start)}-${G.fmtClock(iv.end)}[${iv.name}]`).join('  ') || '全天无遮挡';
  line(`\n[${b.id}] ${b.name} P=(${P.x},${P.y},${P.z})`);
  line(`  综合: ${eff}`);
  for (const pp of res.perPiece) {
    if (pp.intervals.length) {
      line(`  - ${pp.name}(${pp.id}): ` + pp.intervals.map((iv) => `${G.fmtClock(iv.start)}~${G.fmtClock(iv.end)}`).join('  '));
    }
  }
}

line('\n=== 默认选中点 b8 推荐点 (-19,8,15.5) 详查 ===');
{
  const P = L.defaultSelection;
  const res = G.analyzeRoofPoint(P, L, { excludeId: 'b8' });
  line('综合: ' + res.effective.map((iv) => `${G.fmtClock(iv.start)}-${G.fmtClock(iv.end)}[${iv.name}]`).join('  '));
  for (const pp of res.perPiece) if (pp.intervals.length)
    line(`  ${pp.name}: ` + pp.intervals.map((iv) => `${G.fmtClock(iv.start)}~${G.fmtClock(iv.end)} (${(iv.end-iv.start)*60|0}min)`).join('  '));
  // 在怪兽遮挡区间中点，检查射线命中的怪兽部件位置
  const mi = res.perPiece.find((p) => p.id === 'monster');
  if (mi && mi.intervals[0]) {
    const mid = (mi.intervals[0].start + mi.intervals[0].end) / 2;
    const s = G.solarPosition(L.latDeg, L.dayOfYear, mid);
    const t = (L.monster.z - P.z) / s.u.z;
    const q = { x: P.x + t * s.u.x, y: P.y + t * s.u.y, z: L.monster.z };
    line(`  怪兽遮挡中点 ${G.fmtClock(mid)}: h=${s.hDeg.toFixed(2)} az=${s.azDeg.toFixed(1)} 射线穿怪兽面于 Q=(${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z}) 局部=(${ (q.x-L.monster.x).toFixed(2)},${q.y.toFixed(2)})`);
  }
}

line('\n=== 预置时刻阴影接收面统计（怪兽投影落在哪些面）===');
for (const p of L.presets) {
  const s = G.solarPosition(L.latDeg, L.dayOfYear, p.time);
  const sh = G.computeShadowWorld(L, s);
  line(`\n-- ${p.label} ${p.clock} (h=${s.hDeg.toFixed(1)} az=${s.azDeg.toFixed(1)}) 地面子路径=${sh.groundPolys.length} --`);
  for (const dc of sh.decals) {
    // 统计投影多边形的屏幕无关包围范围
    let xs = [], ys = [], zs = [];
    for (const poly of dc.polys) for (const q of poly) { xs.push(q.x); ys.push(q.y); zs.push(q.z); }
    const fmt = (a) => `[${Math.min(...a).toFixed(1)},${Math.max(...a).toFixed(1)}]`;
    line(`  ${dc.receiverId.padEnd(10)} ${(dc.face||'').padEnd(4)} 多边形=${dc.polys.length} X${fmt(xs)} Y${fmt(ys)} Z${fmt(zs)}`);
  }
}

line('\n=== 相机包络（W=1200,H=760）===');
{
  const cam = G.fitCamera(L, 1200, 760);
  line(`K=${cam.K.toFixed(3)} CX=${cam.CX.toFixed(1)} CY=${cam.CY.toFixed(1)}`);
  // 投影几个关键点检查是否在画布内
  const pts = [
    ['地面左下', { x: L.ground.x0, y: 0, z: L.ground.z0 }],
    ['地面右下', { x: L.ground.x1, y: 0, z: L.ground.z0 }],
    ['地面后左', { x: L.ground.x0, y: 0, z: L.ground.z1 }],
    ['地面后右', { x: L.ground.x1, y: 0, z: L.ground.z1 }],
    ['塔吊顶', { x: 35.7, y: 24, z: 24.1 }],
    ['怪兽角尖', { x: 0, y: 14.25, z: 1.5 }],
    ['中央主楼顶', { x: 3, y: 22, z: 16 }],
  ];
  for (const [name, p] of pts) {
    const [sx, sy] = G.project(cam, p);
    line(`  ${name}: screen=(${sx.toFixed(0)}, ${sy.toFixed(0)}) ${sx>=0&&sx<=1200&&sy>=0&&sy<=760?'OK':'OUT'}`);
  }
}
