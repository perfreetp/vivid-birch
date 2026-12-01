import type { HeightField } from '../heightfield/types';
import { clamp, type Vec3 } from '../geometry/vecMath';

export type SlopeZone = 'crest' | 'slope' | 'valleyFloor';

export interface SlopeSample {
  x: number;
  z: number;
  height: number;
  /** 坡度角（弧度，0 为水平） */
  angle: number;
  normal: Vec3;
  zone: SlopeZone;
}

/** 由法线计算坡度角。 */
export function slopeAngle(normal: Vec3): number {
  // normal.y = cos(angle)
  return Math.acos(clamp(normal[1], -1, 1));
}

/**
 * 按高度分位 + 坡度划分坡位带：
 * - valleyFloor：高程处于最低分位带且坡度平缓
 * - crest：高程处于最高分位带
 * - slope：其余
 */
export function classifyZone(
  height: number,
  angle: number,
  range: { min: number; max: number },
  floorAngle = 0.18,
): SlopeZone {
  const t = (height - range.min) / Math.max(1e-6, range.max - range.min);
  if (t < 0.22 && angle < floorAngle) return 'valleyFloor';
  if (t > 0.72) return 'crest';
  return 'slope';
}

/** 栅格化采样全区，供植被撒播与分析使用。 */
export function sampleSlopeGrid(
  hf: HeightField,
  resolution = 96,
): SlopeSample[] {
  const { minX, maxX, minZ, maxZ } = hf.bounds;
  const samples: SlopeSample[] = [];
  for (let iz = 0; iz < resolution; iz++) {
    const z = minZ + ((maxZ - minZ) * (iz + 0.5)) / resolution;
    for (let ix = 0; ix < resolution; ix++) {
      const x = minX + ((maxX - minX) * (ix + 0.5)) / resolution;
      const h = hf.height(x, z);
      const normal = hf.normal(x, z);
      const angle = slopeAngle(normal);
      samples.push({
        x,
        z,
        height: h,
        angle,
        normal,
        zone: classifyZone(h, angle, hf.heightRange),
      });
    }
  }
  return samples;
}
