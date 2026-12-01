import {
  BoundingBox,
  BUFFER_STATIC,
  Color,
  CylinderGeometry,
  Entity,
  Mat4,
  Mesh,
  MeshInstance,
  Quat,
  Vec3,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { PlantInstance } from '../../domain/vegetation/scatter';
import type { VegetationBucketParams } from '../../state/schema';
import { createVegetationMaterial } from '../materials';
import type { SceneLayers } from '../layers';

const TINTS: Record<string, Color> = {
  pine: new Color(0.12, 0.28, 0.14),
  shrub: new Color(0.28, 0.36, 0.16),
  grass: new Color(0.42, 0.46, 0.2),
};

/**
 * 植被实例化适配器：物种 × 坡位带 一个桶，一次 draw call。
 * 硬不变量：缓冲 BUFFER_STATIC，撒播后拖拽期永不 setData；重撒才销毁重建。
 */
export class VegetationAdapter {
  readonly entity: Entity;
  private meshInstance: MeshInstance | null = null;
  private vertexBuffer: VertexBuffer | null = null;
  private mesh: Mesh | null = null;

  constructor(
    private readonly app: AppBase,
    private readonly params: VegetationBucketParams,
    private readonly plants: PlantInstance[],
    private readonly layers: SceneLayers,
  ) {
    this.entity = new Entity(`veg-${params.id}`);
    this.build();
    app.root.addChild(this.entity);
  }

  get bucketId(): string {
    return this.params.id;
  }

  private build(): void {
    if (this.plants.length === 0) return;
    const device = this.app.graphicsDevice;
    const geometry =
      this.params.speciesId === 'grass'
        ? new CylinderGeometry({ radius: 0.25, height: 1.4, heightSegments: 1, capSegments: 5 })
        : new CylinderGeometry({ radius: 0.7, height: 3.2, heightSegments: 2, capSegments: 6 });
    this.mesh = Mesh.fromGeometry(device, geometry);

    const format = VertexFormat.getDefaultInstancingFormat(device);
    const matrices = new Float32Array(this.plants.length * 16);
    const mat4 = new Mat4();
    const pos = new Vec3();
    const rot = new Quat();
    const scl = new Vec3();
    this.plants.forEach((plant, i) => {
      pos.set(plant.position[0], plant.position[1], plant.position[2]);
      rot.setFromEulerAngles(0, (plant.rotationY * 180) / Math.PI, 0);
      scl.set(plant.uniformScale, plant.uniformScale, plant.uniformScale);
      mat4.setTRS(pos, rot, scl);
      matrices.set(mat4.data, i * 16);
    });

    this.vertexBuffer = new VertexBuffer(device, format, this.plants.length, {
      data: matrices,
      usage: BUFFER_STATIC,
    });

    const tint = TINTS[this.params.speciesId] ?? TINTS.shrub;
    const material = createVegetationMaterial(tint);
    this.meshInstance = new MeshInstance(this.mesh, material);
    this.meshInstance.setInstancing(this.vertexBuffer, true);
    this.meshInstance.instancingCount = this.plants.length;
    this.meshInstance.castShadows = this.params.castShadows;
    this.meshInstance.receiveShadows = false;
    this.meshInstance.setCustomAabb(this.computeBucketAabb());

    this.entity.addComponent('render', {
      meshInstances: [this.meshInstance],
      layers: [this.layers.world.id],
    });
  }

  private computeBucketAabb(): BoundingBox {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const p of this.plants) {
      minX = Math.min(minX, p.position[0]);
      minY = Math.min(minY, p.position[1]);
      minZ = Math.min(minZ, p.position[2]);
      maxX = Math.max(maxX, p.position[0]);
      maxY = Math.max(maxY, p.position[1] + 4 * p.uniformScale);
      maxZ = Math.max(maxZ, p.position[2]);
    }
    const box = new BoundingBox();
    box.setMinMax(new Vec3(minX, minY, minZ), new Vec3(maxX, maxY, maxZ));
    return box;
  }

  destroy(): void {
    this.vertexBuffer?.destroy();
    this.meshInstance?.material?.destroy();
    this.mesh?.destroy();
    this.entity.destroy();
  }
}
