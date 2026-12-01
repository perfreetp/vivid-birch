import { clampToBounds, type HeightField } from './types';
import { normalize, type Vec3 } from '../geometry/vecMath';

export interface Ray {
  origin: Vec3;
  /** 无需预归一化，内部归一 */
  direction: Vec3;
}

export interface RayHit {
  point: Vec3;
  normal: Vec3;
  /** 射线参数 t */
  t: number;
}

/**
 * 解析地形射线检测（替代 PlayCanvas Picker —— WebGPU 下同步 Picker 不可用）。
 * 策略：沿射线按固定步长前进，找到 y 从地表上方穿到下方的区间，
 * 再在该区间做二分逼近地表。确定性、无 GPU 回读。
 */
export function raycastHeightfield(
  hf: HeightField,
  ray: Ray,
  options: { maxDistance?: number; step?: number; bisections?: number } = {},
): RayHit | null {
  const maxDistance = options.maxDistance ?? hf.bounds.maxX * 4;
  const step = options.step ?? Math.max(1, (hf.bounds.maxX - hf.bounds.minX) / 240);
  const bisections = options.bisections ?? 14;

  const dir = normalize(ray.direction);
  const [ox, oy, oz] = ray.origin;
  const [dx, dy, dz] = dir;

  let prevT = 0;
  let prevDelta = oy - hf.height(ox, oz);

  for (let t = step; t <= maxDistance; t += step) {
    const x = ox + dx * t;
    const y = oy + dy * t;
    const z = oz + dz * t;
    const [cx, cz] = clampToBounds(hf.bounds, x, z);
    // 射线已离开水平范围且仍朝外走 → 终止
    if (cx !== x || cz !== z) {
      if (dy >= 0) return null;
    }
    const delta = y - hf.height(cx, cz);
    if (prevDelta >= 0 && delta <= 0) {
      // 在 [prevT, t] 间穿越地表，二分
      let lo = prevT;
      let hi = t;
      for (let i = 0; i < bisections; i++) {
        const mid = (lo + hi) / 2;
        const mx = ox + dx * mid;
        const my = oy + dy * mid;
        const mz = oz + dz * mid;
        const [bcx, bcz] = clampToBounds(hf.bounds, mx, mz);
        if (my - hf.height(bcx, bcz) >= 0) lo = mid;
        else hi = mid;
      }
      const hitT = (lo + hi) / 2;
      const hx = ox + dx * hitT;
      const hz = oz + dz * hitT;
      const [fx, fz] = clampToBounds(hf.bounds, hx, hz);
      return {
        point: [fx, hf.height(fx, fz), fz],
        normal: hf.normal(fx, fz),
        t: hitT,
      };
    }
    prevT = t;
    prevDelta = delta;
  }
  return null;
}
