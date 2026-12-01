import type { HeightField } from '../heightfield/types';
import { distanceXZ, type Vec3 } from '../geometry/vecMath';

export type Polyline = Vec3[];

/** 在规则采样栅格上对单个高程 level 做 marching squares，返回等高线折线（世界坐标，含 y=level）。 */
export function extractContours(
  hf: HeightField,
  level: number,
  resolution = 120,
): Polyline[] {
  const { minX, maxX, minZ, maxZ } = hf.bounds;
  const nx = resolution;
  const nz = resolution;
  const values = new Float32Array((nx + 1) * (nz + 1));
  for (let iz = 0; iz <= nz; iz++) {
    const z = minZ + ((maxZ - minZ) * iz) / nz;
    for (let ix = 0; ix <= nx; ix++) {
      const x = minX + ((maxX - minX) * ix) / nx;
      values[iz * (nx + 1) + ix] = hf.height(x, z) - level;
    }
  }
  const toWorld = (ix: number, iz: number): [number, number] => [
    minX + ((maxX - minX) * ix) / nx,
    minZ + ((maxZ - minZ) * iz) / nz,
  ];

  // 线段表：每个 cell 最多 2 条线段，端点在 cell 四条边上以插值定位
  const segments: Array<[Vec3, Vec3]> = [];
  const edgePoint = (edge: number, ix: number, iz: number): Vec3 => {
    const v = (i: number, j: number) => values[j * (nx + 1) + i];
    const interp = (a: number, b: number) => {
      const denom = b - a;
      return Math.abs(denom) < 1e-9 ? 0.5 : -a / denom;
    };
    let t: number;
    let wx: number;
    let wz: number;
    switch (edge) {
      case 0: // 下边 i 方向
        t = interp(v(ix, iz), v(ix + 1, iz));
        [wx, wz] = toWorld(ix + t, iz);
        break;
      case 1: // 右边 j 方向
        t = interp(v(ix + 1, iz), v(ix + 1, iz + 1));
        [wx, wz] = toWorld(ix + 1, iz + t);
        break;
      case 2: // 上边 i 方向
        t = interp(v(ix, iz + 1), v(ix + 1, iz + 1));
        [wx, wz] = toWorld(ix + t, iz + 1);
        break;
      default: // 左边 j 方向
        t = interp(v(ix, iz), v(ix, iz + 1));
        [wx, wz] = toWorld(ix, iz + t);
    }
    return [wx, level, wz];
  };

  // marching squares 边对表（索引 0..15，-1 结尾）
  const TABLE: number[][] = [
    [],
    [0, 3],
    [0, 1],
    [1, 3],
    [1, 2],
    [0, 1, 2, 3],
    [0, 2],
    [2, 3],
    [2, 3],
    [0, 2],
    [0, 3, 1, 2],
    [1, 2],
    [1, 3],
    [0, 1],
    [0, 3],
    [],
  ];

  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const v = (i: number, j: number) => values[j * (nx + 1) + i];
      let idx = 0;
      if (v(ix, iz) > 0) idx |= 1;
      if (v(ix + 1, iz) > 0) idx |= 2;
      if (v(ix + 1, iz + 1) > 0) idx |= 4;
      if (v(ix, iz + 1) > 0) idx |= 8;
      const edges = TABLE[idx];
      for (let k = 0; k < edges.length; k += 2) {
        segments.push([edgePoint(edges[k], ix, iz), edgePoint(edges[k + 1], ix, iz)]);
      }
    }
  }

  const chains = stitchSegments(segments);
  return chains.map((c) => simplifyPolyline(c, (maxX - minX) / nx * 0.6));
}

/** 把共享端点的线段缝成折线链（容差内合并）。 */
function stitchSegments(segments: Array<[Vec3, Vec3]>, tol = 1e-4): Polyline[] {
  const chains: Polyline[] = [];
  const remaining = segments.map((s) => [s[0], s[1]] as [Vec3, Vec3]);
  const near = (a: Vec3, b: Vec3) => distanceXZ(a, b) <= tol;

  while (remaining.length > 0) {
    const [firstA, firstB] = remaining.pop()!;
    const chain: Polyline = [firstA, firstB];
    let extended = true;
    while (extended) {
      extended = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];
      for (let i = remaining.length - 1; i >= 0; i--) {
        const [a, b] = remaining[i];
        if (near(tail, a)) {
          chain.push(b);
          remaining.splice(i, 1);
          extended = true;
        } else if (near(tail, b)) {
          chain.push(a);
          remaining.splice(i, 1);
          extended = true;
        } else if (near(head, b)) {
          chain.unshift(a);
          remaining.splice(i, 1);
          extended = true;
        } else if (near(head, a)) {
          chain.unshift(b);
          remaining.splice(i, 1);
          extended = true;
        }
      }
    }
    chains.push(chain);
  }
  return chains;
}

/** Douglas–Peucker 折线简化（XZ 平面）。 */
export function simplifyPolyline(points: Polyline, tolerance: number): Polyline {
  if (points.length <= 2) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  const perpDistance = (p: Vec3, a: Vec3, b: Vec3): number => {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-12) return distanceXZ(p, a);
    let t = ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    return distanceXZ(p, [a[0] + t * dx, p[1], a[2] + t * dz]);
  };
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDist = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = perpDistance(points[i], points[first], points[last]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > tolerance && index > 0) {
      keep[index] = true;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** 生成一组均匀分层的等高线高程值。 */
export function contourLevels(
  hf: HeightField,
  count: number,
): { level: number; index: number }[] {
  const { min, max } = hf.heightRange;
  const out: { level: number; index: number }[] = [];
  for (let i = 1; i <= count; i++) {
    const level = min + ((max - min) * i) / (count + 1);
    out.push({ level, index: i - 1 });
  }
  return out;
}
