import { Entity, MeshInstance, StandardMaterial, Texture } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { HeightField } from '../../domain/heightfield/types';
import { buildGridData, createGridMesh } from '../meshFactory';
import { createTerrainMaterial } from '../materials';
import type { SceneLayers } from '../layers';

/**
 * 地形适配器：一个置换网格实体。
 * 不变量：仅在地形修订（导入/参数变更）时重建，太阳拖拽期间永不重建。
 */
export class TerrainAdapter {
  readonly entity: Entity;
  private meshInstances: MeshInstance[] = [];
  private hf: HeightField;
  private segments: number;

  constructor(
    private readonly app: AppBase,
    hf: HeightField,
    segments: number,
    private readonly layers: SceneLayers,
    satellite: Texture | null = null,
  ) {
    this.hf = hf;
    this.segments = segments;
    this.entity = new Entity('terrain');
    this.rebuild(satellite);
    app.root.addChild(this.entity);
  }

  get heightField(): HeightField {
    return this.hf;
  }

  rebuild(satellite: Texture | null): void {
    // 清理旧渲染组件资源
    const old = this.entity.render;
    if (old) {
      for (const mi of old.meshInstances) {
        mi.material?.destroy();
        if (mi.mesh) mi.mesh.destroy();
      }
      this.entity.removeComponent('render');
    }

    const data = buildGridData(this.hf, this.segments);
    const mesh = createGridMesh(this.app.graphicsDevice, data);
    const material = createTerrainMaterial(satellite);
    const meshInstance = new MeshInstance(mesh, material);
    meshInstance.castShadows = true;
    meshInstance.receiveShadows = true;
    this.meshInstances = [meshInstance];

    this.entity.addComponent('render', {
      meshInstances: this.meshInstances,
      layers: [this.layers.world.id],
    });
  }

  replaceHeightField(hf: HeightField, segments: number, satellite: Texture | null): void {
    this.hf = hf;
    this.segments = segments;
    this.rebuild(satellite);
  }

  /** 仅换卫星贴图（高程不变时不重建网格）。 */
  setSatellite(texture: Texture | null): void {
    const mat = this.meshInstances[0]?.material as StandardMaterial | undefined;
    if (!mat) return;
    mat.diffuseMap = texture;
    if (!texture) mat.diffuse.set(0.36, 0.42, 0.28);
    mat.update();
  }
}
