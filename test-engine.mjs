// 引擎核心行为验证：确定性、手刷锁定、改树高不动位置
import { buildTerrain } from './src/engine/terrain.js';
import { BrushMask } from './src/engine/mask.js';
import { computeTrees, DEFAULT_PARAMS, globalMul } from './src/engine/scatter.js';
import { DEFAULT_SPECIES } from './src/engine/species.js';

const terrain = buildTerrain(7);
const mask = new BrushMask(terrain.world, 256);
const params = { ...DEFAULT_PARAMS };
const base = (x, z) => globalMul(terrain, params, x, z);

// 1) 同一种子两次撒布完全一致
const a = computeTrees(terrain, params, DEFAULT_SPECIES, mask).trees;
const b = computeTrees(terrain, params, DEFAULT_SPECIES, mask).trees;
console.log('树数:', a.length);
console.log('1. 确定性(同种子两次一致):', JSON.stringify(a) === JSON.stringify(b) ? 'PASS' : 'FAIL');

// 2) 手刷一片密林后调低坡度阈值：手刷区的树必须原地保留
for (let ang = 0; ang < Math.PI * 2; ang += 0.05) {
  for (let r = 0; r < 40; r += 3) {
    mask.paint(Math.cos(ang) * r, Math.sin(ang) * r, 6, 1.8, 1, 'dense', base);
  }
}
const before = computeTrees(terrain, params, DEFAULT_SPECIES, mask).trees;
const inZone = (t) => Math.hypot(t.x, t.z) < 45;
const zoneBefore = before.filter(inZone);
const after = computeTrees(terrain, { ...params, slopeThreshold: 12 }, DEFAULT_SPECIES, mask).trees;
const zoneAfter = after.filter(inZone);
const key = (t) => `${t.x.toFixed(3)},${t.z.toFixed(3)},${t.h.toFixed(3)},${t.sp}`;
const setBefore = new Set(zoneBefore.map(key));
const kept = zoneAfter.filter((t) => setBefore.has(key(t))).length;
console.log('2. 手刷区锁定(调阈值后区内树全保留):',
  zoneBefore.length > 0 && kept === zoneBefore.length && zoneBefore.length === zoneAfter.length ? 'PASS' : 'FAIL',
  `(区内 ${zoneBefore.length} → ${zoneAfter.length}, 保留 ${kept})`);

// 3) 改树种高度区间：位置不变，树高变
const sp2 = DEFAULT_SPECIES.map((s) => (s.id === 'spruce' ? { ...s, hMin: 20, hMax: 30 } : s));
const t1 = computeTrees(terrain, params, DEFAULT_SPECIES, mask).trees;
const t2 = computeTrees(terrain, params, sp2, mask).trees;
const samePos = t1.length === t2.length && t1.every((t, i) => t.x === t2[i].x && t.z === t2[i].z && t.sp === t2[i].sp);
const hChanged = t1.some((t, i) => t.h !== t2[i].h);
console.log('3. 改高度区间位置不跳:', samePos && hChanged ? 'PASS' : 'FAIL');

// 4) 陡坡比谷底疏
const stats = computeTrees(terrain, params, DEFAULT_SPECIES, mask).stats;
console.log('4. 分层统计 [谷底,下坡,中坡,上坡]:', stats.perBand.join(' / '),
  stats.perBand[0] > stats.perBand[3] ? 'PASS' : 'FAIL');
