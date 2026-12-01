import {
  Layer,
  SORTMODE_MANUAL,
  SORTMODE_BACK2FRONT,
  type AppBase,
  type CameraComponent,
} from 'playcanvas';

export const LAYER_WORLD = 'ValleyWorld';
export const LAYER_FOG = 'ValleyFog';
export const LAYER_SHAFT = 'ValleyShaft';
export const LAYER_GIZMO = 'ValleyGizmo';

export interface SceneLayers {
  world: Layer;
  fog: Layer;
  shaft: Layer;
  gizmo: Layer;
}

/**
 * 显式建层并排序：不透明世界 → 手动排序雾层 → 加法光束 → 调试/手柄。
 * 雾层用 SORTMODE_MANUAL + drawOrder 保证文档栈序稳定；光束加法混合无需互排。
 */
export function createLayers(app: AppBase, camera: CameraComponent): SceneLayers {
  const world = app.scene.layers.getLayerByName('World') as Layer;
  const fog = new Layer({ name: LAYER_FOG });
  fog.transparentSortMode = SORTMODE_MANUAL;
  const shaft = new Layer({ name: LAYER_SHAFT });
  shaft.transparentSortMode = SORTMODE_BACK2FRONT;
  const gizmo = new Layer({ name: LAYER_GIZMO });
  gizmo.transparentSortMode = SORTMODE_BACK2FRONT;

  const composition = app.scene.layers;
  const worldIndex = composition.getOpaqueIndex(world);
  composition.insert(fog, worldIndex + 1);
  composition.insert(shaft, worldIndex + 2);
  composition.insert(gizmo, worldIndex + 3);

  camera.layers = camera.layers
    .filter((id) => id !== fog.id && id !== shaft.id && id !== gizmo.id)
    .concat([fog.id, shaft.id, gizmo.id]);

  return { world, fog, shaft, gizmo };
}
