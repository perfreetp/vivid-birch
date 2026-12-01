import { Color, Entity, Vec3 } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { SceneLayers } from '../layers';

/**
 * 轻量调试/吸附指示：用 app.drawLine 绘制机位锥、焦点连线与吸附高亮。
 * 全部在 gizmo 层，不参与场景阴影与透明排序。
 */
export class GizmoRenderer {
  private readonly lines: Array<{ a: Vec3; b: Vec3; color: Color }> = [];

  constructor(private readonly app: AppBase, private readonly layers: SceneLayers) {}

  addLine(a: Vec3, b: Vec3, color: Color): void {
    this.lines.push({ a: a.clone(), b: b.clone(), color: color.clone() });
  }

  addBox(center: Vec3, size: number, color: Color): void {
    const s = size / 2;
    const corners = [
      new Vec3(center.x - s, center.y - s, center.z - s),
      new Vec3(center.x + s, center.y - s, center.z - s),
      new Vec3(center.x + s, center.y + s, center.z - s),
      new Vec3(center.x - s, center.y + s, center.z - s),
      new Vec3(center.x - s, center.y - s, center.z + s),
      new Vec3(center.x + s, center.y - s, center.z + s),
      new Vec3(center.x + s, center.y + s, center.z + s),
      new Vec3(center.x - s, center.y + s, center.z + s),
    ];
    const edges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [i, j] of edges) this.addLine(corners[i], corners[j], color);
  }

  clear(): void {
    this.lines.length = 0;
  }

  /** 每帧由 SceneController 在 framerender 前调用。 */
  flush(): void {
    for (const line of this.lines) {
      this.app.drawLine(line.a, line.b, line.color, true, this.layers.gizmo);
    }
  }

  createIndicatorEntity(): Entity {
    const e = new Entity('snap-indicator');
    return e;
  }
}
