import {
  BLEND_NORMAL,
  Color,
  Entity,
  Mesh,
  MeshInstance,
  StandardMaterial,
} from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { HeightField } from '../../domain/heightfield/types';
import type { FogLayer } from '../../state/schema';
import type { SceneLayers } from '../layers';

/**
 * 单层体积雾：贴面地形的低多边形薄壳（顶面 = 地表 + band.top，底面 = band.bottom）。
 * 密度经 material.opacity 热更新；几何仅在 band/范围变化时重建。
 */
export class FogLayerAdapter {
  readonly entity: Entity;
  readonly layer: FogLayer;
  private meshInstance: MeshInstance;
  private material: StandardMaterial;
  private mesh: Mesh;

  constructor(
    private readonly app: AppBase,
    layer: FogLayer,
    private readonly hf: HeightField,
    private readonly sceneLayers: SceneLayers,
  ) {
    this.layer = layer;
    this.entity = new Entity(`fog-${layer.id}`);
    this.material = new StandardMaterial();
    this.material.name = `fog-mat-${layer.id}`;
    this.material.diffuse = new Color(layer.color[0], layer.color[1], layer.color[2]);
    this.material.emissive = new Color(
      layer.color[0] * 0.4,
      layer.color[1] * 0.4,
      layer.color[2] * 0.4,
    );
    this.material.blendType = BLEND_NORMAL;
    this.material.opacity = layer.density;
    this.material.depthWrite = false;
    this.material.alphaWrite = false;
    this.material.update();

    this.mesh = this.buildSlabMesh();
    this.meshInstance = new MeshInstance(this.mesh, this.material);
    this.meshInstance.drawOrder = layer.order;
    this.meshInstance.castShadows = false;
    this.meshInstance.receiveShadows = false;

    this.entity.addComponent('render', {
      meshInstances: [this.meshInstance],
      layers: [this.sceneLayers.fog.id],
    });
    app.root.addChild(this.entity);
  }

  /** 热更新密度（拖拽期调用，不触发材质重编译）。 */
  setDensity(density: number): void {
    this.material.opacity = density;
  }

  setColor(color: FogLayer['color']): void {
    this.material.diffuse.set(color[0], color[1], color[2]);
    this.material.emissive.set(color[0] * 0.4, color[1] * 0.4, color[2] * 0.4);
    this.material.update();
  }

  setOrder(order: number): void {
    this.meshInstance.drawOrder = order;
  }

  /** band/范围/贴面变化 → 重建几何（走提交命令，非密度编辑）。 */
  rebuildGeometry(layer: FogLayer): void {
    (this as { layer: FogLayer }).layer = layer;
    this.mesh.destroy();
    this.mesh = this.buildSlabMesh();
    this.meshInstance.mesh = this.mesh;
  }

  private buildSlabMesh(): Mesh {
    const seg = 28;
    const { cx, cz, rx, rz } = this.layer.horizontalBounds;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const rows = seg + 1;

    // 顶面与底面两副网格，顶点顺序保证法线朝外
    for (let surface = 0; surface < 2; surface++) {
      const isTop = surface === 0;
      const base = positions.length / 3;
      for (let iz = 0; iz <= seg; iz++) {
        const z = cz - rz + (2 * rz * iz) / seg;
        for (let ix = 0; ix <= seg; ix++) {
          const x = cx - rx + (2 * rx * ix) / seg;
          const ground = this.hf.height(x, z);
          const y = isTop ? ground + this.layer.band.top : ground + this.layer.band.bottom;
          positions.push(x, y, z);
          uvs.push(ix / seg, iz / seg);
        }
      }
      for (let iz = 0; iz < seg; iz++) {
        for (let ix = 0; ix < seg; ix++) {
          const a = base + iz * rows + ix;
          const b = a + 1;
          const c = a + rows;
          const d = c + 1;
          if (isTop) {
            indices.push(a, c, b, b, c, d);
          } else {
            indices.push(a, b, c, b, d, c);
          }
        }
      }
    }

    const mesh = new Mesh(this.app.graphicsDevice);
    mesh.setPositions(positions);
    mesh.setUvs(0, uvs);
    mesh.setIndices(indices);
    mesh.update();
    return mesh;
  }

  destroy(): void {
    this.material.destroy();
    this.mesh.destroy();
    this.entity.destroy();
  }
}
