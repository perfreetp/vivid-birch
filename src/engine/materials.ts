import {
  BLEND_ADDITIVEALPHA,
  BLEND_NORMAL,
  Color,
  DITHER_NONE,
  StandardMaterial,
  Texture,
} from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';

/** 地形材质：支持卫星底图叠加；线性高程纹理不参与光照颜色。 */
export function createTerrainMaterial(satellite: Texture | null): StandardMaterial {
  const mat = new StandardMaterial();
  mat.name = 'valley-terrain';
  if (satellite) {
    mat.diffuseMap = satellite;
    mat.useMetalness = false;
  } else {
    mat.diffuse = new Color(0.36, 0.42, 0.28);
  }
  mat.specular.set(0.08, 0.08, 0.08);
  mat.gloss = 0.35;
  mat.update();
  return mat;
}

/** 植被材质：alphaTest 裁切保证实例化阴影边缘正确，不用透明混合。 */
export function createVegetationMaterial(tint: Color): StandardMaterial {
  const mat = new StandardMaterial();
  mat.name = 'valley-vegetation';
  mat.diffuse = tint;
  mat.alphaTest = 0.5;
  mat.opacity = 1;
  mat.update();
  return mat;
}

/**
 * 体积雾材质（标准材质 + 透明配置）。
 * 密度在拖拽期通过 setParameter/opacity 调整，不调用 update()。
 */
export function createFogMaterial(color: Color, density: number): StandardMaterial {
  const mat = new StandardMaterial();
  mat.name = 'valley-fog-layer';
  mat.diffuse = color;
  mat.emissive = color.clone().mulScalar(0.35);
  mat.blendType = BLEND_NORMAL;
  mat.opacity = density;
  mat.depthWrite = false;
  mat.alphaWrite = false;
  mat.opacityDither = DITHER_NONE;
  mat.update();
  return mat;
}

/** 光束材质：加法混合、不写深度，depthTest 保留以让地形正确遮挡。 */
export function createShaftMaterial(device: GraphicsDevice, tint: Color): StandardMaterial {
  void device;
  const mat = new StandardMaterial();
  mat.name = 'valley-light-shaft';
  mat.diffuse = new Color(0, 0, 0);
  mat.emissive = tint.clone();
  mat.blendType = BLEND_ADDITIVEALPHA;
  mat.opacity = 0.55;
  mat.depthWrite = false;
  mat.alphaWrite = false;
  mat.update();
  return mat;
}
