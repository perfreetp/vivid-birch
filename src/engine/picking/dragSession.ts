import { Vec3 } from 'playcanvas';
import type { CameraComponent } from 'playcanvas';
import { raycastHeightfield, type RayHit } from '../../domain/heightfield/raycast';
import type { HeightField } from '../../domain/heightfield/types';
import { ContourIndex, snapPoint, type RigSnapInfo, type SnapResult } from '../../domain/snapping/snap';

export type DragMode = 'camera' | 'sun' | 'fog' | 'none';

export interface DragConfig {
  mode: DragMode;
  movingRigId?: string;
  thresholds: { contour: number; rig: number };
  enabled: { contour: boolean; rig: boolean };
  onMove: (point: Vec3, snap: SnapResult) => void;
  onCommit: (point: Vec3, snap: SnapResult) => void;
}

/**
 * 拖拽会话：屏幕指针 → 世界射线 → 解析地形射线检测 → 吸附 → 瞬态移动/松手提交。
 * 中间过程零 store/网络写入；pointerup 才产生一条合并命令。
 */
export class DragSession {
  private active = false;
  private frameCounter = 0;
  private lastSnap: SnapResult | null = null;
  private readonly rayOrigin = new Vec3();
  private readonly rayFar = new Vec3();
  private readonly scratchDir = new Vec3();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: CameraComponent,
    private readonly hf: HeightField,
    private readonly contours: ContourIndex,
    private readonly rigs: () => RigSnapInfo[],
    private readonly config: DragConfig,
  ) {}

  start(clientX: number, clientY: number): void {
    this.active = true;
    this.handleMove(clientX, clientY);
  }

  move(clientX: number, clientY: number): void {
    if (!this.active) return;
    this.handleMove(clientX, clientY);
  }

  end(): void {
    if (!this.active) return;
    this.active = false;
    if (this.lastSnap) {
      const point = new Vec3(this.lastSnap.point[0], this.lastSnap.point[1], this.lastSnap.point[2]);
      this.config.onCommit(point, this.lastSnap);
    }
    this.lastSnap = null;
  }

  get isActive(): boolean {
    return this.active;
  }

  private handleMove(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    this.camera.screenToWorld(x, y, this.camera.nearClip, this.rayOrigin);
    this.camera.screenToWorld(x, y, this.camera.farClip, this.rayFar);
    this.scratchDir.sub2(this.rayFar, this.rayOrigin).normalize();

    const hit: RayHit | null = raycastHeightfield(this.hf, {
      origin: [this.rayOrigin.x, this.rayOrigin.y, this.rayOrigin.z],
      direction: [this.scratchDir.x, this.scratchDir.y, this.scratchDir.z],
    });
    if (!hit) return;

    // 吸附每 4 帧计算一次，其余帧复用以保证光位拖拽流畅
    this.frameCounter++;
    if (!this.lastSnap || this.frameCounter % 4 === 0) {
      this.lastSnap = snapPoint(
        {
          point: hit.point,
          thresholds: this.config.thresholds,
          enabled: this.config.enabled,
          movingRigId: this.config.movingRigId,
        },
        { contours: this.contours, rigs: this.rigs(), hf: this.hf },
      );
    }
    const point = new Vec3(
      this.lastSnap.point[0],
      this.lastSnap.point[1],
      this.lastSnap.point[2],
    );
    this.config.onMove(point, this.lastSnap);
  }
}
