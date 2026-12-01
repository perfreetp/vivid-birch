import { Color, Entity, Vec3 } from 'playcanvas';
import type { SunState } from '../../state/schema';

/**
 * 太阳装配：定向光沿实体 -Y 照射，故 lookAt 后需 rotateLocal(90,0,0)。
 * 方位角/高度角 → 天球方向；拖拽期每帧只改朝向，零 store/网络写入。
 */
export class SunRig {
  readonly entity: Entity;
  private dir = new Vec3();

  constructor() {
    this.entity = new Entity('sun');
    this.entity.addComponent('light', {
      type: 'directional',
      castShadows: true,
      shadowDistance: 320,
      shadowResolution: 2048,
      shadowBias: 0.25,
      normalOffsetBias: 0.12,
      intensity: 3,
      color: new Color(1, 0.86, 0.66),
    });
  }

  /** 由方位角（绕 Y）与高度角（地平线以上）得到指向地心方向的光向量。 */
  static directionFromAngles(azimuth: number, elevation: number, out: Vec3): Vec3 {
    const cosE = Math.cos(elevation);
    // 光行进方向（从太阳指向地面）
    out.set(
      -cosE * Math.sin(azimuth),
      -Math.sin(elevation),
      -cosE * Math.cos(azimuth),
    );
    return out.normalize();
  }

  get direction(): Vec3 {
    return SunRig.directionFromAngles(
      this.entity.enabled ? this.azimuth : this.azimuth,
      this.elevation,
      this.dir,
    );
  }

  private azimuth = 0;
  private elevation = 0;

  apply(state: SunState): void {
    this.azimuth = state.azimuth;
    this.elevation = state.elevation;
    const light = this.entity.light!;
    light.intensity = state.intensity;
    light.color = new Color(state.color[0], state.color[1], state.color[2]);
    light.castShadows = state.castShadows;
    this.orient(state.azimuth, state.elevation);
  }

  /** 拖拽期瞬态调用：只更新朝向，不提交状态。 */
  orient(azimuth: number, elevation: number): void {
    this.azimuth = azimuth;
    this.elevation = elevation;
    SunRig.directionFromAngles(azimuth, elevation, this.dir);
    // 目标点 = 位置 + 光方向；先 lookAt（-Z 对准），再旋 90° 使 -Y 对准
    const target = new Vec3().copy(this.entity.getPosition()).add(this.dir);
    this.entity.lookAt(target);
    this.entity.rotateLocal(90, 0, 0);
  }

  /** 光束四边形朝向（与光行进方向一致）。 */
  shaftDirection(out: Vec3): Vec3 {
    return SunRig.directionFromAngles(this.azimuth, this.elevation, out);
  }
}
