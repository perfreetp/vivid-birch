import type { HeightField } from '../heightfield/types';
import type { Vec3 } from '../geometry/vecMath';

export interface ValleyAnalysis {
  /** 沟谷走向角（弧度） */
  axisAngle: number;
  /** 走向单位向量（XZ） */
  axisDirection: Vec3;
  /** 谷底平均宽度（米） */
  floorWidth: number;
  /** 平均坡度角（弧度） */
  averageSlope: number;
  /** 谷底中心线采样点 */
  centerline: Vec3[];
  /** 最低谷底点 */
  lowestPoint: Vec3;
}

/**
 * 沟谷测绘分析：沿一系列横向剖面找最低点连成中心线，
 * 再对中心线做 PCA 得主方向；谷底宽度由剖面两侧坡度阈值交点估算。
 */
export function analyzeValley(hf: HeightField, sections = 40, crossSteps = 80): ValleyAnalysis {
  const { minX, maxX, minZ, maxZ } = hf.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const halfSpan = (maxX - minX) / 2;

  // 先做一次粗扫描：用低高度点的协方差主轴估沟轴方向
  let sumX = 0;
  let sumZ = 0;
  let lowCount = 0;
  const probe = 48;
  const threshold = hf.heightRange.min + (hf.heightRange.max - hf.heightRange.min) * 0.35;
  for (let iz = 0; iz < probe; iz++) {
    const z = minZ + ((maxZ - minZ) * iz) / probe;
    for (let ix = 0; ix < probe; ix++) {
      const x = minX + ((maxX - minX) * ix) / probe;
      if (hf.height(x, z) <= threshold) {
        sumX += x;
        sumZ += z;
        lowCount++;
      }
    }
  }
  const meanX = lowCount ? sumX / lowCount : cx;
  const meanZ = lowCount ? sumZ / lowCount : cz;
  let covXX = 0;
  let covXZ = 0;
  let covZZ = 0;
  for (let iz = 0; iz < probe; iz++) {
    const z = minZ + ((maxZ - minZ) * iz) / probe;
    for (let ix = 0; ix < probe; ix++) {
      const x = minX + ((maxX - minX) * ix) / probe;
      if (hf.height(x, z) <= threshold) {
        const dx = x - meanX;
        const dz = z - meanZ;
        covXX += dx * dx;
        covXZ += dx * dz;
        covZZ += dz * dz;
      }
    }
  }
  // 2x2 对称矩阵主特征向量
  const trace = covXX + covZZ;
  const diff = covXX - covZZ;
  const eigenvalue = trace / 2 + Math.sqrt((diff / 2) ** 2 + covXZ * covXZ);
  let ax: number;
  let az: number;
  if (Math.abs(covXZ) > 1e-9) {
    ax = eigenvalue - covZZ;
    az = covXZ;
  } else {
    ax = covXX >= covZZ ? 1 : 0;
    az = covXX >= covZZ ? 0 : 1;
  }
  const axisLen = Math.hypot(ax, az) || 1;
  ax /= axisLen;
  az /= axisLen;
  const axisAngle = Math.atan2(az, ax);

  // 垂直沟轴的横向方向
  const px = -az;
  const pz = ax;

  const centerline: Vec3[] = [];
  const widths: number[] = [];
  const slopes: number[] = [];
  let lowest: Vec3 = [meanX, hf.height(meanX, meanZ), meanZ];

  for (let s = 0; s < sections; s++) {
    const u = -halfSpan * 0.9 + (1.8 * halfSpan * s) / (sections - 1);
    const baseX = meanX + ax * u;
    const baseZ = meanZ + az * u;
    let bestH = Infinity;
    let bestV = 0;
    const profile: Array<{ v: number; h: number }> = [];
    for (let k = 0; k <= crossSteps; k++) {
      const v = -halfSpan + (2 * halfSpan * k) / crossSteps;
      const x = baseX + px * v;
      const z = baseZ + pz * v;
      const h = hf.height(x, z);
      profile.push({ v, h });
      if (h < bestH) {
        bestH = h;
        bestV = v;
      }
    }
    centerline.push([baseX + px * bestV, bestH, baseZ + pz * bestV]);
    if (bestH < lowest[1]) {
      lowest = [baseX + px * bestV, bestH, baseZ + pz * bestV];
    }
    // 谷底宽度：剖面高度首次超过最低点 + 相对高差 15% 的两侧 v 距离
    const band = (hf.heightRange.max - hf.heightRange.min) * 0.15;
    let left = bestV;
    let right = bestV;
    for (const pt of profile) {
      if (pt.v < bestV && pt.h > bestH + band) left = Math.max(left, pt.v);
      if (pt.v > bestV && pt.h > bestH + band) {
        right = pt.v;
        break;
      }
    }
    widths.push(right - left);
    // 平均坡度：相邻剖面点高差/水平距
    for (let k = 1; k < profile.length; k++) {
      const dh = profile[k].h - profile[k - 1].h;
      const dv = profile[k].v - profile[k - 1].v;
      if (Math.abs(dv) > 1e-9) slopes.push(Math.atan2(Math.abs(dh), Math.abs(dv)));
    }
  }

  return {
    axisAngle,
    axisDirection: [ax, 0, az],
    floorWidth: widths.reduce((a, b) => a + b, 0) / Math.max(1, widths.length),
    averageSlope: slopes.reduce((a, b) => a + b, 0) / Math.max(1, slopes.length),
    centerline,
    lowestPoint: lowest,
  };
}
