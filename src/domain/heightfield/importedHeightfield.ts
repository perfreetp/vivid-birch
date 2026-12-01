import { finiteDifferenceNormal, type Bounds2D, type HeightField } from './types';
import { clamp, type Vec3 } from '../geometry/vecMath';

/** 解码后的高程栅格（线性空间，0..1 或真实高程）。 */
export interface HeightmapGrid {
  /** 行优先 Float32 高程值（已是世界米制高度更佳；否则配合 heightScale） */
  data: Float32Array;
  resolution: number;
  /** 世界边长（米） */
  worldSize: number;
  /** 像素值到米的缩放 */
  heightScale: number;
  /** 高程竖直偏移（米） */
  heightOffset: number;
}

/** 由导入的灰度高程图构建的 HeightField（双线性采样）。 */
export class ImportedHeightfield implements HeightField {
  readonly bounds: Bounds2D;
  readonly heightRange: { min: number; max: number };
  private readonly grid: HeightmapGrid;

  constructor(grid: HeightmapGrid) {
    this.grid = grid;
    const half = grid.worldSize / 2;
    this.bounds = { minX: -half, maxX: half, minZ: -half, maxZ: half };
    let min = Infinity;
    let max = -Infinity;
    for (const v of grid.data) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    this.heightRange = {
      min: min * grid.heightScale + grid.heightOffset,
      max: max * grid.heightScale + grid.heightOffset,
    };
  }

  private sampleRaw(x: number, z: number): number {
    const { data, resolution, worldSize, heightScale, heightOffset } = this.grid;
    const fx = ((x + worldSize / 2) / worldSize) * (resolution - 1);
    const fz = ((z + worldSize / 2) / worldSize) * (resolution - 1);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
    const at = (ixx: number, izz: number): number => {
      const cx = clamp(ixx, 0, resolution - 1);
      const cz = clamp(izz, 0, resolution - 1);
      return data[cz * resolution + cx];
    };
    const a = at(ix, iz);
    const b = at(ix + 1, iz);
    const c = at(ix, iz + 1);
    const d = at(ix + 1, iz + 1);
    const top = a + (b - a) * tx;
    const bottom = c + (d - c) * tx;
    return (top + (bottom - top) * tz) * heightScale + heightOffset;
  }

  height(x: number, z: number): number {
    return this.sampleRaw(x, z);
  }

  normal(x: number, z: number): Vec3 {
    return finiteDifferenceNormal(this, x, z, worldSizeToEpsilon(this.grid.worldSize));
  }
}

function worldSizeToEpsilon(worldSize: number): number {
  return Math.max(0.5, worldSize / 200);
}

/**
 * 把 ImageData 的灰度通道转为高程栅格。
 * 卫星/彩色图取感知亮度；要求调用方在 worker 中解码。
 */
export function imageDataToHeightmap(
  image: ImageData,
  worldSize: number,
  heightScale: number,
  heightOffset = 0,
): HeightmapGrid {
  const { data, width, height } = image;
  if (width !== height) {
    throw new Error('高程图必须为正方形栅格');
  }
  const out = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    // 线性感知亮度（输入假定为 sRGB，近似反伽马）
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    out[i] = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  return { data: out, resolution: width, worldSize, heightScale, heightOffset };
}
