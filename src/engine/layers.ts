// 场层构建：木纹、刀痕（自动 + 手调）、磨损、墨色沉积
// 所有场均为 Float32Array 灰度场，坐标用物理 mm，确定性来自 seed 哈希
import { fbm2, hash2 } from './rng';
import { WOOD_PRESETS } from './presets';
import type { ManualStroke, PlateParams } from './types';

export interface Fields {
  resX: number;
  resY: number;
  length: number;
  width: number;
  /** 木纹底色（线性 sRGB 0..255） */
  woodR: Float32Array;
  woodG: Float32Array;
  woodB: Float32Array;
  /** 木纹自身的高低起伏 */
  grainH: Float32Array;
  /** 刀痕凹槽深度 0..1 */
  groove: Float32Array;
  /** 凹槽边缘毛刺（微隆起）0..1 */
  burr: Float32Array;
  /** 磨损亮痕 0..1 */
  wear: Float32Array;
  /** 综合高度场 */
  height: Float32Array;
  /** 墨色沉积 0..1 */
  ink: Float32Array;
}

interface Pt {
  x: number;
  y: number;
}

interface Groove {
  pts: Pt[];
  width: number;
  depth: number;
  burr: number;
  seed: number;
}

/** 长边目标分辨率，短边按比例缩放 */
export function resolutionFor(length: number, width: number): { resX: number; resY: number } {
  const resX = 768;
  const resY = Math.max(96, Math.round((resX * width) / length));
  return { resX, resY };
}

export function createFields(params: PlateParams): Fields {
  const { resX, resY } = resolutionFor(params.length, params.width);
  const n = resX * resY;
  return {
    resX,
    resY,
    length: params.length,
    width: params.width,
    woodR: new Float32Array(n),
    woodG: new Float32Array(n),
    woodB: new Float32Array(n),
    grainH: new Float32Array(n),
    groove: new Float32Array(n),
    burr: new Float32Array(n),
    wear: new Float32Array(n),
    height: new Float32Array(n),
    ink: new Float32Array(n),
  };
}

/** 像素中心 -> mm 坐标（原点在版块中心，x 沿长边） */
export function pxToMM(f: Fields, px: number, py: number): Pt {
  return {
    x: ((px + 0.5) / f.resX) * f.length - f.length / 2,
    y: ((py + 0.5) / f.resY) * f.width - f.width / 2,
  };
}

/** mm 坐标 -> 像素（取最近邻索引用） */
export function mmToPx(f: Fields, x: number, y: number): { px: number; py: number } {
  return {
    px: Math.round(((x + f.length / 2) / f.length) * f.resX - 0.5),
    py: Math.round(((y + f.width / 2) / f.width) * f.resY - 0.5),
  };
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// ---------------- 木纹层 ----------------

export function buildWoodLayer(f: Fields, params: PlateParams): void {
  const preset = WOOD_PRESETS[params.species];
  const seed = params.seed;
  for (let py = 0; py < f.resY; py++) {
    for (let px = 0; px < f.resX; px++) {
      const i = py * f.resX + px;
      const { x, y } = pxToMM(f, px, py);

      // 纹理沿长边(x)：条纹相位主要由 y 决定，x 方向缓慢漂移
      const warp = (fbm2(seed + 11, x * 0.012, y * 0.012) - 0.5) * 6;
      const phase = (y + warp) * preset.ringFreq;
      const rings = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2 + fbm2(seed + 23, x * 0.008, y * 0.05) * 3);
      const fiber = fbm2(seed + 37, x * 0.06, y * 0.5); // 顺长边走的细纤维
      const broad = fbm2(seed + 51, x * 0.004, y * 0.004); // 大块色差

      // 木节：低频噪声定位，内部环形扭曲
      const knotField = fbm2(seed + 67, x * 0.01 + 90, y * 0.01 + 90);
      let knot = 0;
      if (knotField > 0.72 - preset.knotChance * 0.25) {
        const kx = (fbm2(seed + 71, Math.floor((x + 500) / 60), Math.floor((y + 500) / 60)) - 0.5) * 60;
        const ky = (fbm2(seed + 73, Math.floor((x + 500) / 60) + 7, Math.floor((y + 500) / 60)) - 0.5) * 60;
        const d = Math.hypot(x - kx, y - ky);
        if (d < 9) {
          knot = (1 - d / 9) * (0.5 + 0.5 * Math.sin(d * 2.4));
        }
      }

      const g = preset.grainStrength;
      const tone = (rings - 0.5) * 0.55 * g + (fiber - 0.5) * 0.35 * g + (broad - 0.5) * 0.5;
      const t = Math.min(1, Math.max(-1, tone - knot * 0.9));
      const src = t >= 0 ? preset.light : preset.dark;
      const k = Math.abs(t);
      f.woodR[i] = mix(preset.base[0], src[0], k);
      f.woodG[i] = mix(preset.base[1], src[1], k);
      f.woodB[i] = mix(preset.base[2], src[2], k);
      f.grainH[i] = (rings - 0.5) * 0.12 * g + (fiber - 0.5) * 0.08 * preset.roughness - knot * 0.1;
    }
  }
}

// ---------------- 刀痕层 ----------------

const CELL_MM = 22;

/** 自动刀痕：按 mm 网格 + 哈希生成。格子索引相对版块角点，扩尺寸后旧格刀痕不变，新格补排 */
export function buildAutoGrooves(params: PlateParams): Groove[] {
  const seed = params.seed;
  const grooves: Groove[] = [];
  if (params.grooveDensity <= 0) return grooves;
  const chance = params.grooveDensity * 0.85;
  const nx = Math.ceil(params.length / CELL_MM);
  const ny = Math.ceil(params.width / CELL_MM);
  const x0 = -params.length / 2;
  const y0 = -params.width / 2;

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const r = hash2(seed + 101, ix, iy);
      if (r > chance) continue;
      const ox = x0 + ix * CELL_MM + hash2(seed + 102, ix, iy) * CELL_MM;
      const oy = y0 + iy * CELL_MM + hash2(seed + 103, ix, iy) * CELL_MM;
      const cross = hash2(seed + 104, ix, iy) > 0.88;
      const angle = cross
        ? 0.9 + hash2(seed + 105, ix, iy) * 0.5
        : (hash2(seed + 106, ix, iy) - 0.5) * 0.5;
      const len = 6 + hash2(seed + 107, ix, iy) * 16;
      const width = 1.1 + hash2(seed + 108, ix, iy) * 1.4;
      const depth = 0.55 + hash2(seed + 109, ix, iy) * 0.45;
      const bend = (hash2(seed + 110, ix, iy) - 0.5) * 4;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const pts: Pt[] = [];
      const steps = 6;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps - 0.5;
        const along = t * len;
        const perp = Math.sin((s / steps) * Math.PI) * bend;
        pts.push({
          x: ox + along * cos - perp * sin,
          y: oy + along * sin + perp * cos,
        });
      }
      grooves.push({
        pts,
        width,
        depth,
        burr: 0.25 + hash2(seed + 111, ix, iy) * 0.5,
        seed: (seed + ix * 73856093) ^ (iy * 19349663),
      });
    }
  }
  return grooves;
}

/** 手调笔触转刀痕（mm 坐标原样保留，与版块尺寸无关） */
function strokesToGrooves(strokes: ManualStroke[]): Groove[] {
  return strokes
    .filter((s) => s.tool === 'carve')
    .map((s, idx) => ({
      pts: s.points.map((p) => ({ ...p })),
      width: s.sizeMm,
      depth: 0.7 * s.strength + 0.3,
      burr: 0.6 * s.strength,
      seed: idx * 2654435761,
    }));
}

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

function stampGroove(f: Fields, g: Groove, presetRoughness: number): void {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of g.pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const pad = g.width * 1.6;
  const p0 = mmToPx(f, minX - pad, minY - pad);
  const p1 = mmToPx(f, maxX + pad, maxY + pad);
  const px0 = Math.max(0, p0.px), py0 = Math.max(0, p0.py);
  const px1 = Math.min(f.resX - 1, p1.px), py1 = Math.min(f.resY - 1, p1.py);
  const halfW = g.width / 2;

  for (let py = py0; py <= py1; py++) {
    for (let px = px0; px <= px1; px++) {
      const m = pxToMM(f, px, py);
      let d = Infinity;
      let nearA = g.pts[0];
      let nearB = g.pts[0];
      let nearT = 0;
      for (let s = 0; s < g.pts.length - 1; s++) {
        const a = g.pts[s];
        const b = g.pts[s + 1];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const l2 = vx * vx + vy * vy;
        let t = l2 > 0 ? ((m.x - a.x) * vx + (m.y - a.y) * vy) / l2 : 0;
        t = Math.max(0, Math.min(1, t));
        const dd = Math.hypot(m.x - (a.x + vx * t), m.y - (a.y + vy * t));
        if (dd < d) {
          d = dd;
          nearA = a;
          nearB = b;
          nearT = t;
        }
      }
      if (d > halfW + g.width * 0.9) continue;
      const i = py * f.resX + px;

      // 凹槽：平滑剖面
      const q = Math.max(0, 1 - d / halfW);
      const depth = Math.pow(q, 1.7) * g.depth;
      // 沿刀刃走向加细碎起伏，模拟刀面颤纹
      const alongX = nearA.x + (nearB.x - nearA.x) * nearT;
      const chatter = 0.85 + 0.3 * fbm2(g.seed & 0x7fffffff, alongX * 1.4, d * 3);
      f.groove[i] = Math.min(1, Math.max(f.groove[i], depth * chatter));

      // 边缘毛刺：槽口两侧的微隆起，带粗糙噪声
      const edgeSigma = g.width * 0.26;
      const edge = Math.exp(-((d - halfW) * (d - halfW)) / (2 * edgeSigma * edgeSigma));
      const rough = 0.55 + 0.9 * fbm2((g.seed ^ 0x9e3779b9) & 0x7fffffff, alongX * 2.2, m.y * 1.7);
      f.burr[i] = Math.max(f.burr[i], edge * rough * g.burr * (0.4 + presetRoughness));
    }
  }
}

export function buildGrooveLayer(f: Fields, params: PlateParams, strokes: ManualStroke[]): void {
  const preset = WOOD_PRESETS[params.species];
  const autos = buildAutoGrooves(params);
  const manuals = strokesToGrooves(strokes);
  for (const g of autos) stampGroove(f, g, preset.roughness);
  for (const g of manuals) stampGroove(f, g, preset.roughness);
}

// ---------------- 磨损层 ----------------

export function buildWearLayer(f: Fields, params: PlateParams, strokes: ManualStroke[]): void {
  const w = params.wear;
  const edgeRange = Math.min(20, Math.min(f.length, f.width) * 0.12);
  const cornerRange = edgeRange * 2.2;
  const hx = f.length / 2;
  const hy = f.width / 2;

  for (let py = 0; py < f.resY; py++) {
    for (let px = 0; px < f.resX; px++) {
      const i = py * f.resX + px;
      const { x, y } = pxToMM(f, px, py);
      const edgeDist = Math.min(hx - Math.abs(x), hy - Math.abs(y));
      const edgeWear = (1 - smoothstep(0, edgeRange, edgeDist)) * w;

      const cornerD = Math.min(
        Math.hypot(hx - Math.abs(x), hy - Math.abs(y)),
        Math.hypot(hx - Math.abs(x), hy + Math.abs(y)),
      );
      const cornerWear = (1 - smoothstep(0, cornerRange, cornerD)) * w * 0.9;

      // 常印区域：低频色块决定的中部磨痕
      const printBlob = smoothstep(0.5, 0.78, fbm2(params.seed + 131, x * 0.01 + 30, y * 0.01 + 30));
      const interior = smoothstep(edgeRange * 0.5, edgeRange * 2, edgeDist);
      const printWear = printBlob * interior * w * 0.4;

      f.wear[i] = Math.min(1.2, Math.max(edgeWear, cornerWear) + printWear);
    }
  }

  // 手调磨损：提亮笔刷叠加，擦除笔刷削减
  for (const s of strokes) {
    if (s.tool !== 'wearBrighten' && s.tool !== 'wearErase') continue;
    const sign = s.tool === 'wearBrighten' ? 1 : -1;
    const half = s.sizeMm / 2;
    for (let k = 0; k < s.points.length - 1; k++) {
      const a = s.points[k];
      const b = s.points[k + 1];
      const p0 = mmToPx(f, Math.min(a.x, b.x) - half, Math.min(a.y, b.y) - half);
      const p1 = mmToPx(f, Math.max(a.x, b.x) + half, Math.max(a.y, b.y) + half);
      for (let py = Math.max(0, p0.py); py <= Math.min(f.resY - 1, p1.py); py++) {
        for (let px = Math.max(0, p0.px); px <= Math.min(f.resX - 1, p1.px); px++) {
          const m = pxToMM(f, px, py);
          const d = distToSeg(m, a, b);
          if (d > half) continue;
          const q = Math.pow(1 - d / half, 1.4) * s.strength;
          const i = py * f.resX + px;
          f.wear[i] = Math.max(0, Math.min(1.2, f.wear[i] + sign * q));
        }
      }
    }
  }
}

// ---------------- 高度与墨色 ----------------

export function buildHeightAndInk(f: Fields, params: PlateParams): void {
  const inkStrength = params.ink;
  for (let i = 0; i < f.groove.length; i++) {
    // 磨损会把刃口磨圆、把凹槽填浅
    const wornGroove = f.groove[i] * (1 - f.wear[i] * 0.45);
    const h = f.grainH[i] - wornGroove + f.burr[i] * 0.35 - f.wear[i] * 0.18;
    f.height[i] = h;

    // 低洼处积墨：凹槽为主，其余低处以高度差补充；凸起面留浅
    const lowSpot = Math.max(0, -h);
    let deposition = wornGroove * 0.9 + lowSpot * 0.5;
    deposition += fbm2(params.seed + 149, i % f.resX, Math.floor(i / f.resX)) * 0.06; // 积墨不均
    // 高起的毛刺/凸面减墨
    const highMask = smoothstep(0.05, 0.3, h);
    deposition *= 1 - highMask * 0.85;
    f.ink[i] = Math.min(1, deposition * inkStrength);
  }
}
