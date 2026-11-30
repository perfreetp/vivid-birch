// 全局类型定义：所有手调记录均以物理 mm 坐标存储，保证改尺寸后位置不变

export type WoodSpecies = 'camphor' | 'pear' | 'boxwood' | 'catalpa';

export interface PlateParams {
  /** 长(mm)，纹理沿长边走向 */
  length: number;
  /** 宽(mm) */
  width: number;
  /** 厚(mm)，主要影响 3D 展示 */
  thickness: number;
  species: WoodSpecies;
  /** 随机种子，锁定整套参数 */
  seed: number;
  /** 刀痕密度 0..1 */
  grooveDensity: number;
  /** 磨损程度 0..1 */
  wear: number;
  /** 墨色沉积强度 0..1 */
  ink: number;
}

export type ManualTool = 'carve' | 'wearErase' | 'wearBrighten';

export interface ManualStroke {
  id: string;
  tool: ManualTool;
  /** mm 坐标下的折线点 {x: 沿长边, y: 沿短边}，原点为版块中心 */
  points: { x: number; y: number }[];
  /** 笔刷直径(mm) */
  sizeMm: number;
  /** 强度 0..1 */
  strength: number;
  createdAt: number;
}

export interface PlateDocument {
  name: string;
  params: PlateParams;
  strokes: ManualStroke[];
  updatedAt: number;
}

export interface RectMM {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface EngineOutput {
  /** 合成后的版面色图（贴 Babylon 贴图用） */
  colorCanvas: HTMLCanvasElement;
  /** 高度/凹凸灰度图 */
  heightCanvas: HTMLCanvasElement;
  /** 墨色沉积灰度图（试印与墨色读数用） */
  inkCanvas: HTMLCanvasElement;
  /** 当前栅格分辨率(px) */
  resX: number;
  resY: number;
}
