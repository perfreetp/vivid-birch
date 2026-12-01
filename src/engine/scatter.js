// 撒布引擎：纯函数 computeTrees(terrain, params, species, mask)。
// 每个撒布单元的所有随机量只依赖 (seed, i, j)，所以：
//  - 同一个种子撒出来的分布完全一样，重撒不变样；
//  - 改树种高度区间只换树高，位置不跳；
//  - 手刷过的单元（mask.alpha>0）用遮罩密度，全局阈值变化冲不掉它们。
import { rand01 } from './rng.js';

export const DEFAULT_PARAMS = {
  seed: 12345,
  baseDensity: 0.02,      // 棵 / 单位²
  slopeThreshold: 32,     // 坡度阈值（度）：超过开始变疏
  slopeFalloff: 14,       // 阈值之上多少度内衰减到最疏
  minSlopeFactor: 0.06,   // 陡坡保留的最低密度比例
  bandMul: [1.6, 1.1, 0.7, 0.35], // 谷底密 → 上坡疏
  cellSize: 4,
};

export function slopeFactor(deg, p) {
  if (deg <= p.slopeThreshold) return 1;
  const t = Math.min(1, (deg - p.slopeThreshold) / Math.max(1e-6, p.slopeFalloff));
  const s = t * t * (3 - 2 * t);
  return 1 + (p.minSlopeFactor - 1) * s;
}

// 某点当前的全局密度倍率（坡位 × 坡度），笔刷落笔时快照进遮罩
export function globalMul(terrain, params, x, z) {
  const p = { ...DEFAULT_PARAMS, ...params };
  return p.bandMul[terrain.bandAt(x, z)] * slopeFactor(terrain.getSlope(x, z), p);
}

export function computeTrees(terrain, params, species, mask) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const half = terrain.world / 2;
  const n = Math.ceil(terrain.world / p.cellSize);
  const trees = [];
  const stats = { total: 0, perBand: [0, 0, 0, 0], perSpecies: {} };

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const cx = -half + (i + 0.5) * p.cellSize;
      const cz = -half + (j + 0.5) * p.cellSize;

      const slope = terrain.getSlope(cx, cz);
      const band = terrain.bandAt(cx, cz);
      const m = mask.sample(cx, cz);
      // 手刷区（alpha>0）：密度在落笔时刻已锁定，全局阈值/分层变化冲不掉；
      // 未刷区：跟随当前坡度阈值与坡位分层。
      const d = m.alpha > 0
        ? p.baseDensity * m.mul
        : p.baseDensity * p.bandMul[band] * slopeFactor(slope, p);

      const r0 = rand01(p.seed, i, j, 0);
      if (r0 >= d * p.cellSize * p.cellSize) continue;

      // 沿等高线方向拉长抖动，植被贴着等高线走向分布
      const [tx, tz] = terrain.contourTangent(cx, cz);
      const j1 = rand01(p.seed, i, j, 1) - 0.5;
      const j2 = rand01(p.seed, i, j, 2) - 0.5;
      let x = cx + tx * j1 * p.cellSize * 1.7 - tz * j2 * p.cellSize * 0.6;
      let z = cz + tz * j1 * p.cellSize * 1.7 + tx * j2 * p.cellSize * 0.6;
      x = Math.max(-half + 1, Math.min(half - 1, x));
      z = Math.max(-half + 1, Math.min(half - 1, z));

      // 树种选择：只跟 (seed,i,j) 和树种参数有关，与位置随机量独立
      let sum = 0;
      const ws = new Array(species.length);
      for (let k = 0; k < species.length; k++) {
        const sp = species[k];
        ws[k] = slope <= sp.maxSlope ? sp.weight * sp.bandPref[band] : 0;
        sum += ws[k];
      }
      if (sum <= 0) continue;
      let r = rand01(p.seed, i, j, 3) * sum;
      let si = 0;
      for (; si < species.length - 1; si++) { r -= ws[si]; if (r <= 0) break; }
      const sp = species[si];

      const h = sp.hMin + (sp.hMax - sp.hMin) * rand01(p.seed, i, j, 4);
      const rot = rand01(p.seed, i, j, 5) * Math.PI * 2;
      const y = terrain.getHeight(x, z);

      trees.push({ x, y, z, h, rot, sp: sp.id });
      stats.total++;
      stats.perBand[band]++;
      stats.perSpecies[sp.id] = (stats.perSpecies[sp.id] || 0) + 1;
    }
  }
  return { trees, stats };
}
