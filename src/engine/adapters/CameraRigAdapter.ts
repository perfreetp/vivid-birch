import { Color, Entity, Vec3 } from 'playcanvas';
import type { CameraRig } from '../../state/schema';

/**
 * 机位适配器：相机实体 + 焦点手柄 + 运动方向手柄。
 * 拖拽期直接移动实体（视觉瞬态），pointerup 才由 SceneController 提交命令。
 */
export class CameraRigAdapter {
  readonly entity: Entity;
  readonly focusHandle: Entity;
  readonly moveHandle: Entity;
  readonly rig: CameraRig;

  constructor(rig: CameraRig) {
    this.rig = rig;
    this.entity = new Entity(`cam-${rig.id}`);
    this.entity.addComponent('camera', {
      fov: rig.fov,
      clearColor: new Color(0.55, 0.66, 0.78),
      nearClip: 0.5,
      farClip: 2000,
    });
    this.focusHandle = new Entity(`focus-${rig.id}`);
    this.moveHandle = new Entity(`move-${rig.id}`);
    // 手柄实体创建后再应用首帧数据
    this.applyRig(rig);
  }

  applyRig(rig: CameraRig): void {
    (this as { rig: CameraRig }).rig = rig;
    this.entity.setPosition(rig.position[0], rig.position[1], rig.position[2]);
    this.entity.setRotation(
      rig.orientation[0],
      rig.orientation[1],
      rig.orientation[2],
      rig.orientation[3],
    );
    this.entity.camera!.fov = rig.fov;
    this.focusHandle.setPosition(
      rig.focusTarget[0],
      rig.focusTarget[1],
      rig.focusTarget[2],
    );
    this.moveHandle.setPosition(
      rig.position[0] + rig.moveDirection[0] * 12,
      rig.position[1] + rig.moveDirection[1] * 12,
      rig.position[2] + rig.moveDirection[2] * 12,
    );
  }

  /** 瞬态移动（拖拽中，不进 store）。 */
  setPosition(p: Vec3): void {
    this.entity.setPosition(p);
  }

  get position(): Vec3 {
    return this.entity.getPosition();
  }

  destroy(): void {
    this.entity.destroy();
    this.focusHandle.destroy();
    this.moveHandle.destroy();
  }
}
