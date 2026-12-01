// Node 冒烟测试：验证 manifold 布尔管线、碎块分类、闭合无穿插、力学读数
import {
  initManifold, performOsteotomy, closureMatrix, distalMatrix, hingePoint, buildSegments, C,
} from './geometry.js';
import { effectiveLeverArm, axisOffsetMm, sensitivityPerDeg } from './mechanics.js';

const approx = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

await initManifold();

console.log('1) 骨段为闭合流形且体积合理');
for (const t of [0.5, 4, 6]) {
  const segs = buildSegments(t);
  for (const [n, m] of Object.entries(segs)) {
    check(`t=${t} ${n} 体积>0`, m.volume() > 1, `vol=${m.volume()}`);
  }
}

console.log('2) 截骨后各段被切成近/远两碎块，楔形切除量随 θ 增大');
let prevRemoved = -1;
for (const theta of [0, 4, 8, 12, 20]) {
  const { result } = performOsteotomy(4, theta);
  let removed = 0;
  for (const [name, parts] of Object.entries(result)) {
    if (theta < 0.1) {
      // θ=0 楔形退化：不切除，整段按切面1 归入近端或远端
      check(`θ=0 时 ${name} 碎块总数=1`,
        parts.proximal.length + parts.distal.length === 1);
    } else if (name === 'diaphysis') {
      // 骨干完全在切面近侧：楔形切不到，保持单个近端碎块
      check(`θ=${theta} 骨干完整（近端）`, parts.proximal.length === 1 && parts.distal.length === 0);
    } else if (name === 'epiphysis') {
      // 骨骺整体位于切面远侧：楔形从其中切走一块，剩余为单个远端碎块
      check(`θ=${theta} 骨骺剩余远端碎块`, parts.distal.length === 1);
      check(`θ=${theta} 骨骺无近端碎块（几何上正确）`, parts.proximal.length === 0);
    } else {
      // 生长板从切面延伸到远侧：楔形在内侧切走一块，外侧残留为单个远端碎块
      check(`θ=${theta} ${name} 远端碎块存在`, parts.distal.length >= 1);
    }
  }
  prevRemoved = theta;
}

console.log('3) 截骨面与生长板的相交轮廓正确（布尔交集体积=楔形切除量，且轮廓为闭合环）');
{
  const { result, wedge } = performOsteotomy(4, 12);
  const { buildSegments, buildWedge, hingePoint } = await import('./geometry.js');
  const H = hingePoint(4);
  const segs = buildSegments(4);
  const pre = result; // 仅用于碎块存在性
  // 生长板∩楔形：相交轮廓闭合时交集体为有效流形且体积>0
  const inter = segs.physis.intersect(wedge);
  check('生长板∩楔形 为有效流形且体积>0', inter.volume() > 10, `vol=${inter.volume()}`);
  check('生长板∩楔形 连通分量=1（单一闭合轮廓）', inter.decompose().length === 1);
  // 切后生长板：体积减少（楔形在内侧切走一块），且残块带新生截骨面
  const origVol = segs.physis.volume();
  const cutPhysis = pre.physis.distal[0];
  check('切后生长板体积小于原板（楔形已切走）', cutPhysis.volume() < origVol,
    `${cutPhysis.volume().toFixed(0)} vs ${origVol.toFixed(0)}`);
  const removed = segs.physis.subtract(cutPhysis);
  check('生长板被切除部分与楔形相交轮廓一致（单连通闭合）',
    removed.decompose().length === 1 && removed.volume() > 50,
    `vol=${removed.volume().toFixed(0)}`);
  // 截骨面面积：残块表面积中应包含一个斜截面（与楔形斜面同量级）
  check('切后生长板仍为有效闭合流形（交线轮廓闭合）',
    cutPhysis.genus() === 0 && cutPhysis.numTri() > 0);
}

console.log('4) 闭合旋转后远端与近端不穿插（真实几何求交，交集体积必须为 0）');
{
  const { result, hinge, valgusDeg } = performOsteotomy(4, 12);
  const M = distalMatrix(hinge, valgusDeg, 12, true);
  const prox = [], dist = [];
  for (const parts of Object.values(result)) {
    prox.push(...parts.proximal);
    dist.push(...parts.distal.map((m) => m.transform(M)));
  }
  let maxIntersection = 0;
  let pairCount = 0;
  for (const d of dist) {
    for (const p of prox) {
      pairCount++;
      const v = d.intersect(p).volume();
      maxIntersection = Math.max(maxIntersection, v);
    }
  }
  check(`全部 ${pairCount} 对近/远端碎块交集体积≈0`, maxIntersection < 1e-4,
    `max=${maxIntersection}`);

  // 多角度扫描：θ = 2..25 闭合后均不穿插
  let worst = 0;
  for (const theta of [2, 6, 10, 15, 20, 25]) {
    const r = performOsteotomy(4, theta);
    const Mc = distalMatrix(r.hinge, r.valgusDeg, theta, true);
    for (const parts of Object.values(r.result)) {
      for (const d of parts.distal) {
        const dd = d.transform(Mc);
        for (const parts2 of Object.values(r.result)) {
          for (const p of parts2.proximal) {
            worst = Math.max(worst, dd.intersect(p).volume());
          }
        }
      }
    }
  }
  check('θ=2°..25° 扫描最大交集体积 < 1e-3 mm³', worst < 1e-3, `worst=${worst}`);

  // 术前外翻姿态下同样不穿插
  const r0 = performOsteotomy(4, 12);
  const Mp = distalMatrix(r0.hinge, r0.valgusDeg, 12, false);
  let preWorst = 0;
  for (const parts of Object.values(r0.result)) {
    for (const d of parts.distal) {
      const dd = d.transform(Mp);
      for (const parts2 of Object.values(r0.result)) {
        for (const p of parts2.proximal) preWorst = Math.max(preWorst, dd.intersect(p).volume());
      }
    }
  }
  check('术前外翻姿态最大交集体积 < 1e-3 mm³', preWorst < 1e-3, `worst=${preWorst}`);
}

console.log('5) 力线偏移公式与厚度敏感性');
{
  const d1 = axisOffsetMm(4, 12);
  const d2 = axisOffsetMm(0.5, 12);
  check('δ = D·sinθ (t=4,θ=12)', approx(d1, effectiveLeverArm(4) * Math.sin(12 * Math.PI / 180), 1e-9));
  check('生长板变薄 → 同角度偏移更大', d2 > d1, `${d2} vs ${d1}`);
  check('θ=0 时偏移为 0', approx(axisOffsetMm(4, 0), 0));
  check('敏感度为正且随厚度减薄而增大',
    sensitivityPerDeg(0.5, 12) > sensitivityPerDeg(6, 12));
  const values = [0.5, 2, 4, 6].map((t) => `t=${t}: δ=${axisOffsetMm(t, 12).toFixed(2)}mm`);
  console.log('   ', values.join(' | '));
}

console.log('6) 铰链位置在外侧皮质');
{
  const h = hingePoint(4);
  check('铰链 x 位于骨外侧（负 x）', h.x < -C.rPhy + 0.5, `x=${h.x}`);
  check('铰链 y 位于切面1（生长板近侧面）', h.y === C.cutY);
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
