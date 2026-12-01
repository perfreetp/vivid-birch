import {
  BLEND_ADDITIVEALPHA,
  Color,
  Entity,
  Mesh,
  MeshInstance,
  PlaneGeometry,
  StandardMaterial,
  Vec2,
  Vec3,
} from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { SceneLayers } from '../layers';

/**
 * 光束适配器：两片交叉的加法混合平面，锚点在谷口，纵轴跟随太阳方向。
 * 拖拽期只更新实体朝向与材质透明度，零几何/材质重建。
 */
export class ShaftAdapter {
  readonly entity: Entity;
  private material: StandardMaterial;
  private mesh: Mesh;
  private meshInstance: MeshInstance;
  private readonly anchor: Vec3;

  constructor(
    app: AppBase,
    anchor: Vec3,
    private readonly sceneLayers: SceneLayers,
    tint: Color = new Color(1, 0.9, 0.72),
  ) {
    this.anchor = anchor.clone();
    this.entity = new Entity('light-shaft');
    this.entity.setPosition(anchor);

    this.mesh = Mesh.fromGeometry(
      app.graphicsDevice,
      new PlaneGeometry({ halfExtents: new Vec2(30, 80) }),
    );

    this.material = new StandardMaterial();
    this.material.name = 'shaft-mat';
    this.material.diffuse = new Color(0, 0, 0);
    this.material.emissive = tint.clone();
    this.material.blendType = BLEND_ADDITIVEALPHA;
    this.material.opacity = 0.5;
    this.material.depthWrite = false;
    this.material.alphaWrite = false;
    this.material.update();

    this.meshInstance = new MeshInstance(this.mesh, this.material);
    this.meshInstance.castShadows = false;

    this.entity.addComponent('render', {
      meshInstances: [this.meshInstance],
      layers: [this.sceneLayers.shaft.id],
    });
    app.root.addChild(this.entity);
  }

  /** 每帧热更新：把平面纵轴对准光行进方向。 */
  orientAlong(direction: Vec3): void {
    const target = new Vec3().copy(this.anchor).add(direction);
    this.entity.lookAt(target);
    this.entity.rotateLocal(90, 0, 0);
  }

  setOpacity(opacity: number): void {
    this.material.opacity = opacity;
  }

  setVisible(visible: boolean): void {
    this.entity.enabled = visible;
  }

  setAnchor(anchor: Vec3): void {
    this.anchor.copy(anchor);
    this.entity.setPosition(anchor);
  }

  destroy(): void {
    this.material.destroy();
    this.mesh.destroy();
    this.entity.destroy();
  }
}
