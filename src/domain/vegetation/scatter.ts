import { mulberry32, type Vec3 } from '../geometry/vecMath';
import { sampleSlopeGrid, type SlopeSample, type SlopeZone } from '../analytics/slope';
import type { HeightField } from '../heightfield/types';

export interface ScatterParams {
  seed: number;
  count: number;
  zone: SlopeZone;
  /** 允许的坡度角范围（弧度） */
  slopeRange: readonly [number, number];
  scaleRange: readonly [number, number];
}

export interface PlantInstance {
  position: Vec3;
  /** Y 轴旋转（弧度） */
  rotationY: number;
  uniformScale: number;
  zone: SlopeZone;
}

/**
 * 确定性植被撒播（纯函数）：在坡度栅格上按坡位带与坡度范围过滤，
 * 种子化 RNG 保证同参数可复现；只输出实例变换，渲染侧负责实例化缓冲。
 */
export function scatterVegetation(hf: HeightField, params: ScatterParams): PlantInstance[] {
  const rand = mulberry32(params.seed);
  const grid = sampleSlopeGrid(hf, 110);
  const eligible = grid.filter(
    (s: SlopeSample) =>
      s.zone === params.zone &&
      s.angle >= params.slopeRange[0] &&
      s.angle <= params.slopeRange[1],
  );
  if (eligible.length === 0) return [];

  const out: PlantInstance[] = [];
  const target = Math.min(params.count, eligible.length * 4);
  let attempts = 0;
  const maxAttempts = target * 30;
  while (out.length < target && attempts < maxAttempts) {
    attempts++;
    const sample = eligible[Math.floor(rand() * eligible.length)];
    // 在 cell 内抖动，避免规则点阵
    const jitter = (hf.bounds.maxX - hf.bounds.minX) / 110;
    const x = sample.x + (rand() - 0.5) * jitter;
    const z = sample.z + (rand() - 0.5) * jitter;
    const y = hf.height(x, z);
    out.push({
      position: [x, y, z],
      rotationY: rand() * Math.PI * 2,
      uniformScale: params.scaleRange[0] + rand() * (params.scaleRange[1] - params.scaleRange[0]),
      zone: params.zone,
    });
  }
  return out;
}
