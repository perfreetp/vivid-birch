import paper from 'paper';
import type { DocStore } from '../core/store.js';
import { renderSheet, placeSheet } from './sheet.js';
import { renderRoad, renderSlopePreview } from './road.js';
import { PALETTE } from './palette.js';
import { projectOnPolyline, v } from '../core/geometry.js';
import type { Vec2 } from '../types.js';

export type ToolMode = 'select' | 'slope';

interface HitInfo {
  courtyardId?: string;
  houseId?: string;
  slopeId?: string;
  kind?: string;
}

/** Paper.js 场景控制器：负责重绘、视图变换与全部画布交互 */
export class PaperScene {
  readonly scope: paper.PaperScope;
  private store: DocStore;
  private canvas: HTMLCanvasElement;
  private sheetLayer: paper.Layer;
  private roadLayer: paper.Layer;
  private overlayLayer: paper.Layer;
  private tool: paper.Tool;
  mode: ToolMode = 'select';
  private spacePan = false;
  private drag:
    | { type: 'pan'; last: paper.Point }
    | { type: 'sheet'; id: string; offset: Vec2 }
    | { type: 'slope'; t0: number; grade: number }
    | null = null;

  onSelect: (ids: string[]) => void = () => {};

  constructor(canvas: HTMLCanvasElement, store: DocStore) {
    this.canvas = canvas;
    this.store = store;
    this.scope = paper;
    paper.setup(canvas);

    this.roadLayer = paper.project.activeLayer as paper.Layer;
    this.roadLayer.name = 'road';
    this.sheetLayer = new paper.Layer();
    this.sheetLayer.name = 'sheets';
    this.overlayLayer = new paper.Layer();
    this.overlayLayer.name = 'overlay';

    this.tool = new paper.Tool();
    this.bindEvents();
    this.redraw();

    // 暴露 paper 实例，供自动化测试做视图坐标转换与调试
    (window as unknown as { paper?: paper.PaperScope }).paper = paper;

    this.store.emitter.on('change', () => this.redraw());

    // canvas 的真实尺寸要等布局完成后才确定，延后到下一帧再 resize + 自适应，
    // 否则 fitView 会按默认 300x150 视图计算出错误的缩放
    requestAnimationFrame(() => {
      this.resize();
      this.fitView();
    });
  }

  // ---------- 坐标转换：paper 点(y 向下) -> 模型点(y 向上，毫米) ----------

  private toModel(eventPoint: paper.Point): Vec2 {
    return v(eventPoint.x, -eventPoint.y);
  }

  // ---------- 重绘 ----------

  redraw(): void {
    this.sheetLayer.removeChildren();
    this.roadLayer.removeChildren();
    this.overlayLayer.removeChildren();

    this.roadLayer.activate();
    this.roadLayer.addChild(renderRoad(this.store.doc));

    this.sheetLayer.activate();
    for (const c of this.store.courtyards) {
      const m = this.store.metrics(c.id);
      const p = this.store.placement(c.id);
      if (!m || !p) continue;
      const group = renderSheet(this.store.doc, c, m, this.store.selected.has(c.id));
      placeSheet(group, p.pos, p.angle);
      this.sheetLayer.addChild(group);
    }
    this.overlayLayer.activate();
  }

  fitView(): void {
    const bounds = this.sheetLayer.bounds.unite(this.roadLayer.bounds);
    if (bounds && !bounds.isEmpty()) {
      paper.view.center = bounds.center;
      // view.viewSize 是画布像素尺寸；view.bounds 是项目坐标范围（随 zoom 变化），不能用于算缩放
      const pxW = paper.view.viewSize.width;
      const pxH = paper.view.viewSize.height;
      const scale = Math.min(pxW / bounds.width, pxH / bounds.height) * 0.9;
      // 模型单位为毫米、数值上万，全图适配常需 0.01 以下的缩放
      paper.view.zoom = Math.max(0.0005, Math.min(8, scale));
    }
  }

  setZoom(factor: number): void {
    paper.view.zoom = Math.max(0.0005, Math.min(8, paper.view.zoom * factor));
  }

  // ---------- 命中测试 ----------

  private hitTest(point: paper.Point): HitInfo | null {
    const hit = paper.project.hitTest(point, {
      fill: true,
      stroke: true,
      tolerance: 8,
      class: paper.Path,
    }) as paper.HitResult | null;
    let item: paper.Item | null = hit?.item ?? null;
    while (item && !item.data?.kind) item = item.parent;
    if (!item?.data) return null;
    return item.data as HitInfo;
  }

  // ---------- 交互事件 ----------

  private bindEvents(): void {
    const dom = this.canvas;

    this.tool.on('mousedown', (e: paper.ToolEvent) => this.handleDown(e));
    this.tool.on('mousemove', (e: paper.ToolEvent) => this.handleMove(e));
    this.tool.on('mouseup', (e: paper.ToolEvent) => this.handleUp(e));

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      const anchor = paper.view.center;
      this.setZoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
      paper.view.center = anchor;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !this.spacePan) {
        this.spacePan = true;
        dom.style.cursor = 'grab';
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spacePan = false;
        dom.style.cursor = this.mode === 'slope' ? 'crosshair' : 'default';
      }
    });
    dom.style.cursor = this.mode === 'slope' ? 'crosshair' : 'default';
  }

  setMode(mode: ToolMode): void {
    this.mode = mode;
    this.canvas.style.cursor = mode === 'slope' ? 'crosshair' : 'default';
  }

  private handleDown(e: paper.ToolEvent): void {
    if (this.spacePan || (e.modifiers as { shift?: boolean }).shift) {
      this.drag = { type: 'pan', last: e.point };
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (this.mode === 'slope') {
      const model = this.toModel(e.point);
      const t0 = projectOnPolyline(model, this.store.doc.road.centerline).t;
      this.drag = { type: 'slope', t0, grade: 3 };
      return;
    }

    const hit = this.hitTest(e.point);
    if (hit?.courtyardId) {
      this.store.select([hit.courtyardId]);
      this.onSelect([hit.courtyardId]);
      const p = this.store.placement(hit.courtyardId);
      if (p) {
        const model = this.toModel(e.point);
        this.drag = {
          type: 'sheet',
          id: hit.courtyardId,
          offset: v(model.x - p.pos.x, model.y - p.pos.y),
        };
      }
    } else {
      this.store.select([]);
      this.onSelect([]);
    }
  }

  private handleMove(e: paper.ToolEvent): void {
    if (!this.drag) return;
    if (this.drag.type === 'pan') {
      const delta = e.point.subtract(this.drag.last);
      paper.view.center = paper.view.center.subtract(delta);
      this.drag.last = e.point;
      return;
    }
    if (this.drag.type === 'sheet') {
      const model = this.toModel(e.point);
      this.store.dragSheet(this.drag.id, v(model.x - this.drag.offset.x, model.y - this.drag.offset.y));
      return;
    }
    if (this.drag.type === 'slope') {
      const model = this.toModel(e.point);
      const t1 = projectOnPolyline(model, this.store.doc.road.centerline).t;
      this.overlayLayer.removeChildren();
      this.overlayLayer.addChild(
        renderSlopePreview(this.store.doc.road.centerline, this.drag.t0, t1, this.drag.grade),
      );
    }
  }

  private handleUp(e: paper.ToolEvent): void {
    if (this.drag?.type === 'pan') {
      this.canvas.style.cursor = this.spacePan ? 'grab' : this.mode === 'slope' ? 'crosshair' : 'default';
    } else if (this.drag?.type === 'sheet') {
      this.store.endDrag(this.drag.id);
    } else if (this.drag?.type === 'slope') {
      const model = this.toModel(e.point);
      const t1 = projectOnPolyline(model, this.store.doc.road.centerline).t;
      if (Math.abs(t1 - this.drag.t0) > 0.01) {
        this.store.addSlopeSegment(this.drag.t0, t1, this.drag.grade);
      }
      this.overlayLayer.removeChildren();
    }
    this.drag = null;
  }

  /** 预览坡度值（拖出时由工具栏实时修改） */
  setPreviewGrade(grade: number): void {
    if (this.drag?.type === 'slope') this.drag.grade = grade;
  }

  resize(): void {
    paper.view.viewSize = new paper.Size(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  /** 导出当前场景为 SVG 字符串（功能 7 的图形导出，数据另存 JSON 保持可编辑） */
  exportSVG(): string {
    return paper.project.exportSVG({ asString: true, bounds: 'content' }) as string;
  }

  dispose(): void {
    this.tool.remove();
    paper.project.clear();
  }

  get palette(): typeof PALETTE {
    return PALETTE;
  }
}
