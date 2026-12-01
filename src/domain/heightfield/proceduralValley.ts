import { finiteDifferenceNormal, type Bounds2D, type HeightField } from './types';
import { clamp, makeValueNoise2D, type Vec3 } from '../geometry/vecMath';

/** 程序化沟谷参数。 */
export interface ProceduralValleyParams {
  /** 地形边长（米，正方形） */
  size: number;
  /** 沟谷走向角（弧度，世界 X 轴起算，绕 Y） */
  axisAngle: number;
  /** 谷底半宽（米） */
  floorHalfWidth: number;
  /** 谷坡最大高差（米） */
  depth: number;
  /** 谷坡陡缓系数（越大越陡） */
  slopePower: number;
  /** 沟谷纵向起伏幅度（米），制造蜿蜒/高低错落 */
  meanderAmplitude: number;
  /** 噪声种子 */
  seed: number;
  /** 噪声频率（1/米量级） */
  noiseFrequency: number;
}

export const DEFAULT_VALLEY_PARAMS: ProceduralValleyParams = {
  size: 400,
  axisAngle: 0.32,
  floorHalfWidth: 26,
  depth: 70,
  slopePower: 1.6,
  meanderAmplitude: 14,
  seed: 20260607,
  noiseFrequency: 0.012,
};

/**
 * 程序化 U 型沟谷高程场。
 * 局部坐标：u 沿沟轴、v 垂直沟轴；高度 = 谷坡剖面(v) + 纵向起伏(u) + 多频噪声。
 */
export class ProceduralValley implements HeightField {
  readonly params: ProceduralValleyParams;
  readonly bounds: Bounds2D;
  readonly heightRange: { min: number; max: number };
  private readonly cosA: number;
  private readonly sinA: number;
  private readonly noise: (x: number, z: number) => number;
  private readonly coarseNoise: (x: number, z: number) => number;

  constructor(params: Partial<ProceduralValleyParams> = {}) {
    this.params = { ...DEFAULT_VALLEY_PARAMS, ...params };
    const s = this.params.size;
    this.bounds = { minX: -s / 2, maxX: s / 2, minZ: -s / 2, maxZ: s / 2 };
    this.cosA = Math.cos(this.params.axisAngle);
    this.sinA = Math.sin(this.params.axisAngle);
    this.noise = makeValueNoise2D(this.params.seed);
    this.coarseNoise = makeValueNoise2D(this.params.seed ^ 0x9e3779b9);
    this.heightRange = this.computeHeightRange();
  }

  /** 世界坐标 → 沟谷局部 (u 沿轴, v 横坡)。 */
  toLocal(x: number, z: number): [number, number] {
    const u = x * this.cosA + z * this.sinA;
    const v = -x * this.sinA + z * this.cosA;
    return [u, v];
  }

  /** 沟谷走向单位向量（世界 XZ）。 */
  axisDirection(): Vec3 {
    return [this.cosA, 0, this.sinA];
  }

  height(x: number, z: number): number {
    const p = this.params;
    const [u, v] = this.toLocal(x, z);

    // 谷底中心线随 u 蜿蜒（横坡方向的偏移）
    const centerline = p.meanderAmplitude * Math.sin(u * 0.018) * Math.sin(u * 0.007 + 1.3);
    const d = Math.abs(v - centerline);

    // 谷坡剖面：谷底平坦带 + 幂函数抬升
    let h: number;
    if (d <= p.floorHalfWidth) {
      h = 0;
    } else {
      const t = clamp((d - p.floorHalfWidth) / (p.size * 0.5 - p.floorHalfWidth), 0, 1);
      h = p.depth * Math.pow(t, p.slopePower);
    }

    // 纵向起伏 + 双频地表细节
    const longitudinal = p.meanderAmplitude * 0.35 * Math.sin(u * 0.011 + 0.6);
    const detail =
      (this.noise(x * p.noiseFrequency, z * p.noiseFrequency) - 0.5) * p.depth * 0.08 +
      (this.coarseNoise(x * p.noiseFrequency * 0.31, z * p.noiseFrequency * 0.31) - 0.5) *
        p.depth *
        0.12;

    // 谷底保留少量噪声，避免完全平板
    const floorWeight = d <= p.floorHalfWidth ? 0.25 : 1;
    return h + longitudinal + detail * floorWeight;
  }

  normal(x: number, z: number): Vec3 {
    return finiteDifferenceNormal(this, x, z, 0.6);
  }

  private computeHeightRange(): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    const step = this.params.size / 40;
    for (let x = this.bounds.minX; x <= this.bounds.maxX; x += step) {
      for (let z = this.bounds.minZ; z <= this.bounds.maxZ; z += step) {
        const h = this.height(x, z);
        if (h < min) min = h;
        if (h > max) max = h;
      }
    }
    return { min, max };
  }
}
