import type { Vec3 } from '../geometry/vecMath';

/** 世界坐标包围盒（米）。 */
export interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * 统一高程接口：地形渲染、解析射线检测、等高线、坡度分析、吸附全部共用。
 * 程序化沟谷与导入高程图是两个实现。
 */
export interface HeightField {
  readonly bounds: Bounds2D;
  /** 世界坐标 (x,z) 处的地表高度 y。越界夹紧到边界。 */
  height(x: number, z: number): number;
  /** 有限差分法地表法线（归一化）。 */
  normal(x: number, z: number): Vec3;
  /** 高程范围，供等高线分层与归一化使用。 */
  readonly heightRange: { min: number; max: number };
}

/** 中心有限差分法线，任何 HeightField 实现可复用。 */
export function finiteDifferenceNormal(
  hf: Pick<HeightField, 'height' | 'bounds'>,
  x: number,
  z: number,
  epsilon = 0.5,
): Vec3 {
  const hL = hf.height(x - epsilon, z);
  const hR = hf.height(x + epsilon, z);
  const hD = hf.height(x, z - epsilon);
  const hU = hf.height(x, z + epsilon);
  // 梯度向量；法线 = (-dh/dx, 1, -dh/dz) 归一化
  const nx = (hL - hR) / (2 * epsilon);
  const nz = (hD - hU) / (2 * epsilon);
  const len = Math.hypot(nx, 1, nz);
  return [nx / len, 1 / len, nz / len];
}

export function clampToBounds(b: Bounds2D, x: number, z: number): [number, number] {
  return [
    Math.min(b.maxX, Math.max(b.minX, x)),
    Math.min(b.maxZ, Math.max(b.minZ, z)),
  ];
}
