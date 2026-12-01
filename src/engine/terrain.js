// 地形：U 型谷 + 分形噪声。启动时把谷底/谷坡高程读进来（程序生成或从 JSON 导入），
// 预计算坡度、坡位（归一化高程分带）和等高线切向，供撒布与着色使用。
import { rand01 } from './rng.js';

export const BAND_NAMES = ['谷底', '下坡', '中坡', '上坡'];
// 归一化高程分带阈值
export const BAND_T = [0.18, 0.45, 0.75];

function vnoise(seed, x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = rand01(seed, xi, zi, 11);
  const b = rand01(seed, xi + 1, zi, 11);
  const c = rand01(seed, xi, zi + 1, 11);
  const d = rand01(seed, xi + 1, zi + 1, 11);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

function fbm(seed, x, z, oct = 4) {
  let amp = 1, f = 1, sum = 0, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise(seed + o * 101, x * f, z * f);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export function bandOf(t) {
  if (t < BAND_T[0]) return 0;
  if (t < BAND_T[1]) return 1;
  if (t < BAND_T[2]) return 2;
  return 3;
}

// 由高程数组构建地形数据（采样器 + 派生场）
export function makeTerrain(heights, size, world, seed = null) {
  const half = world / 2;
  const step = world / (size - 1);
  let min = Infinity, max = -Infinity;
  for (let k = 0; k < heights.length; k++) {
    if (heights[k] < min) min = heights[k];
    if (heights[k] > max) max = heights[k];
  }
  const range = Math.max(1e-6, max - min);

  const slopeDeg = new Float32Array(size * size);
  const gradX = new Float32Array(size * size);
  const gradZ = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const il = Math.max(0, i - 1), ir = Math.min(size - 1, i + 1);
      const jd = Math.max(0, j - 1), ju = Math.min(size - 1, j + 1);
      const gx = (heights[j * size + ir] - heights[j * size + il]) / ((ir - il) * step);
      const gz = (heights[ju * size + i] - heights[jd * size + i]) / ((ju - jd) * step);
      gradX[j * size + i] = gx;
      gradZ[j * size + i] = gz;
      slopeDeg[j * size + i] = Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
    }
  }

  function sampleArr(arr, x, z) {
    const fx = Math.min(size - 1.001, Math.max(0, (x + half) / step));
    const fz = Math.min(size - 1.001, Math.max(0, (z + half) / step));
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const a = arr[j * size + i], b = arr[j * size + i + 1];
    const c = arr[(j + 1) * size + i], d = arr[(j + 1) * size + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  return {
    seed, size, world, heights, minH: min, maxH: max,
    getHeight(x, z) { return sampleArr(heights, x, z); },
    getSlope(x, z) { return sampleArr(slopeDeg, x, z); },
    bandT(x, z) { return (sampleArr(heights, x, z) - min) / range; },
    bandAt(x, z) { return bandOf(this.bandT(x, z)); },
    // 等高线切向（与梯度垂直），撒布抖动沿这个方向拉长，植被就贴着等高线走
    contourTangent(x, z) {
      const gx = sampleArr(gradX, x, z), gz = sampleArr(gradZ, x, z);
      const len = Math.hypot(gx, gz);
      if (len < 1e-6) return [1, 0];
      return [-gz / len, gx / len];
    },
  };
}

// 程序生成 U 型谷：谷底平坦微起伏，两侧谷坡抬升，带分形噪声
export function buildTerrain(seed = 7, size = 192, world = 600) {
  const heights = new Float32Array(size * size);
  const half = world / 2;
  const step = world / (size - 1);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = -half + i * step;
      const z = -half + j * step;
      const u = Math.abs(x) / half;
      const valley = Math.pow(u, 2.3) * 95;                       // 谷坡主形
      const walls = fbm(seed, x * 0.008 + 13.7, z * 0.008 + 7.3, 4) * 30 * Math.min(1, u * 1.6 + 0.12);
      const floor = fbm(seed + 31, x * 0.02, z * 0.02, 3) * 5;    // 谷底起伏
      const micro = fbm(seed + 77, x * 0.06, z * 0.06, 2) * 1.2;
      const along = z * 0.025;                                     // 沿谷缓慢倾斜
      heights[j * size + i] = valley + walls + floor + micro + along;
    }
  }
  return makeTerrain(heights, size, world, seed);
}

// 从导入的 JSON 高程构建
export function terrainFromHeights(heightsArr, size, world) {
  const heights = Float32Array.from(heightsArr);
  if (heights.length !== size * size) throw new Error(`高程数量 ${heights.length} 与尺寸 ${size}² 不符`);
  return makeTerrain(heights, size, world, null);
}
