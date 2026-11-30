// 离线标定:窄口处视线(观测点 -> 主峰对景点)与置石/灌木/落叶树冠球的相交关系
// 目标:盛夏(叶量满)射线在窄口被植物球完全挡住;隆冬(叶量最小)所有植物球收缩后射线畅通;
//       置石在任何季节都不得挡住射线(石间留口)。
// 与 garden.js 中的 heightAt / 常量保持同源。

function padCenterH(px, pz, raw) { return raw; }

function rawHeight(x, z) {
  let h = 0;
  h += 9.0 * Math.exp(-(((x + 12) ** 2) + ((z + 50) ** 2)) / (2 * 20 * 20));
  h += 2.6 * Math.exp(-(((x - 52) ** 2) + ((z + 8) ** 2)) / (2 * 30 * 30));
  h += 1.5 * Math.sin(x * 0.055 + 1.7) * Math.cos(z * 0.07 - 0.6);
  h += 0.8 * Math.sin((x + z) * 0.045);
  return h;
}

const PADS = [
  { x: 0, z: -40, r: 14 },
  { x: 86, z: 18, r: 9 },
  { x: -86, z: 22, r: 9 },
];

function heightAt(x, z) {
  let h = rawHeight(x, z);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r) {
      const t = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(d / p.r, 1));
      const target = rawHeight(p.x, p.z);
      h = h * t + target * (1 - t);
    }
  }
  // 水池盆地
  const pd = Math.hypot(x + 48, z - 22);
  if (pd < 15) h -= 2.0 * (1 - pd / 15);
  return Math.max(h, -0.6);
}

// 射线 vs 球:返回最近 t(无交返回 Infinity)
function raySphere(O, D, C, r) {
  const ox = O.x - C.x, oy = O.y - C.y, oz = O.z - C.z;
  const b = ox * D.x + oy * D.y + oz * D.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

// --- 窄口布局候选 ---
const observer = { x: 36, z: -8 };
const target = { x: -12, z: -48, yOffset: 4.2 }; // 主峰山腰对景面

const O = { x: observer.x, y: heightAt(observer.x, observer.z) + 1.6, z: observer.z };
const T = { x: target.x, y: heightAt(target.x, target.z) + target.yOffset, z: target.z };
const Dlen = Math.hypot(T.x - O.x, T.y - O.y, T.z - O.z);
const D = { x: (T.x - O.x) / Dlen, y: (T.y - O.y) / Dlen, z: (T.z - O.z) / Dlen };

// 置石:沿射线走廊两侧垂直偏移 ~7m 夹峙,任何季节都不得压线
const rocks = [
  { x: 32.5, z: -20.0, r: 2.9, h: 4.2 },
  { x: 23.5, z: -9.3, r: 2.9, h: 4.4 },
  { x: 26.5, z: -25.0, r: 2.7, h: 3.8 },
  { x: 17.5, z: -14.3, r: 2.7, h: 4.0 },
];
// 窄口灌木(落叶型,季节伸缩),球心压在射线走廊上
const shrubs = [
  { x: 25, z: -17.2, rSummer: 3.1, rWinter: 0.55, cy: 1.7 },
  { x: 27, z: -15.5, rSummer: 3.1, rWinter: 0.55, cy: 1.7 },
];
// 夹口落叶树(夏冠巨大,冬只剩枝),略偏走廊但夏冠覆盖
const trees = [
  { x: 23.0, z: -19.5, rSummer: 3.5, rWinter: 0.6, cy: 3.3 },
  { x: 28.5, z: -13.5, rSummer: 3.4, rWinter: 0.6, cy: 3.2 },
];

function test(season) {
  const summer = season === 'summer';
  const hits = [];
  for (const rk of rocks) {
    const C = { x: rk.x, y: heightAt(rk.x, rk.z) + rk.h * 0.45, z: rk.z };
    const t = raySphere(O, D, C, rk.r * 0.9);
    if (t < Dlen) hits.push({ kind: 'rock', name: `置石(${rk.x},${rk.z})`, t });
  }
  for (const s of shrubs) {
    const r = summer ? s.rSummer : s.rWinter;
    const C = { x: s.x, y: heightAt(s.x, s.z) + s.cy, z: s.z };
    const t = raySphere(O, D, C, r);
    if (t < Dlen) hits.push({ kind: 'shrub', name: `灌木(${s.x},${s.z})`, t });
  }
  for (const tr of trees) {
    const r = summer ? tr.rSummer : tr.rWinter;
    const C = { x: tr.x, y: heightAt(tr.x, tr.z) + tr.cy, z: tr.z };
    const t = raySphere(O, D, C, r);
    if (t < Dlen) hits.push({ kind: 'tree', name: `落叶树(${tr.x},${tr.z})`, t });
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

console.log('观测点眼高 O =', O);
console.log('对景点   T =', T);
console.log('视线长度 Dlen =', Dlen.toFixed(2));
const summerHits = test('summer');
const winterHits = test('winter');
console.log('\n[盛夏] 遮挡链:', summerHits.map(h => `${h.name}@${h.t.toFixed(1)}m`));
console.log('[隆冬] 遮挡链:', winterHits.map(h => `${h.name}@${h.t.toFixed(1)}m`));

const okSummer = summerHits.length > 0 && summerHits[0].kind !== 'rock';
const okWinter = winterHits.length === 0;
const rocksClean = !summerHits.some(h => h.kind === 'rock') && !winterHits.some(h => h.kind === 'rock');
console.log('\n判定:');
console.log('  夏季被植物遮挡 =', okSummer);
console.log('  冬季视线畅通   =', okWinter);
console.log('  置石始终不挡线 =', rocksClean);
console.log('  总体', okSummer && okWinter && rocksClean ? 'PASS ✅' : 'FAIL ❌');

// 额外:打印射线在窄口断面(x≈25)处的高度与半宽位置,供人工核对
const tGap = (25 - O.x) / D.x;
const pGap = { x: 25, y: O.y + D.y * tGap, z: O.z + D.z * tGap };
console.log('\n射线过 x=25 断面点 =', pGap, ' 地面高 =', heightAt(25, pGap.z).toFixed(2));
