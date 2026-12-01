import type {
  Courtyard,
  HouseFootprint,
  SlopeSegment,
  SurveyDocument,
  Vec2,
} from '../types.js';
import { Emitter } from './emitter.js';
import { computeSheetMetrics, globalDatum, type SheetMetrics } from '../layout/metrics.js';
import { bandLayout, localRelayout, afterDrag, type SheetPlacement } from '../layout/band.js';
import { recomputeLinks, syncHouseDimensions } from '../layout/dimension.js';
import {
  assignSegmentToEntrances,
  createSlopeSegment,
  updateGrade,
} from '../layout/slope.js';
import { polygonBounds, v } from './geometry.js';

export interface DocChange {
  reason:
    | 'load'
    | 'layout'
    | 'drag'
    | 'house-edit'
    | 'slope'
    | 'selection'
    | 'structure';
  courtyardId?: string;
}

export interface MetricsSnapshot {
  datumZ: number;
  metrics: Map<string, SheetMetrics>;
  placements: Map<string, SheetPlacement>;
}

/**
 * 文档状态仓库：持有 SurveyDocument 与派生的图版量算/布局，
 * 所有变更经此入口发出，渲染层订阅 change 事件。
 */
export class DocStore {
  doc: SurveyDocument;
  snapshot: MetricsSnapshot;
  selected = new Set<string>();
  readonly emitter = new Emitter<{ change: DocChange }>();

  constructor(doc: SurveyDocument) {
    this.doc = doc;
    this.snapshot = this.recompute('all');
  }

  // ---------- 派生量算 ----------

  private recompute(scope: 'all' | 'layout', changedId?: string): MetricsSnapshot {
    const datumZ = globalDatum(this.doc.courtyards);
    const metrics = new Map<string, SheetMetrics>();
    for (const c of this.doc.courtyards) {
      const m = computeSheetMetrics(c, datumZ);
      metrics.set(c.id, m);
      recomputeLinks(c, m);
    }
    let placements: Map<string, SheetPlacement>;
    if (scope === 'all' || !changedId) {
      placements = bandLayout(this.doc.courtyards, this.doc.road.centerline, metrics);
    } else {
      placements = localRelayout(
        changedId,
        this.doc.courtyards,
        this.doc.road.centerline,
        metrics,
      );
    }
    this.writeBackPlacements(placements);
    return { datumZ, metrics, placements };
  }

  private writeBackPlacements(placements: Map<string, SheetPlacement>): void {
    for (const c of this.doc.courtyards) {
      const p = placements.get(c.id);
      if (!p) continue;
      c.sheetPos = { ...p.pos };
      c.sheetAngle = p.angle;
    }
  }

  get courtyards(): Courtyard[] {
    return this.doc.courtyards;
  }

  courtyard(id: string): Courtyard | undefined {
    return this.doc.courtyards.find((c) => c.id === id);
  }

  metrics(id: string): SheetMetrics | undefined {
    return this.snapshot.metrics.get(id);
  }

  placement(id: string): SheetPlacement | undefined {
    return this.snapshot.placements.get(id);
  }

  // ---------- 选择 ----------

  select(ids: string[]): void {
    this.selected = new Set(ids);
    this.emitter.emit('change', { reason: 'selection' });
  }

  toggleSelect(id: string): void {
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.emitter.emit('change', { reason: 'selection' });
  }

  // ---------- 功能 6：拖动图版，关联内容成组移动，其他图版让位 ----------

  dragSheet(id: string, modelPos: Vec2): void {
    // 拖动过程中只更新位姿，不触发全局重排，保证跟手
    const p = this.snapshot.placements.get(id);
    if (!p) return;
    p.pos = { ...modelPos };
    const c = this.courtyard(id);
    if (c) c.sheetPos = { ...modelPos };
    this.emitter.emit('change', { reason: 'drag', courtyardId: id });
  }

  endDrag(id: string): void {
    const c = this.courtyard(id);
    const p = this.snapshot.placements.get(id);
    if (!c || !p) return;
    c.manual = true;
    const next = afterDrag(id, p.pos, p.angle, this.doc.courtyards, this.snapshot.metrics);
    this.snapshot.placements = next;
    this.writeBackPlacements(next);
    this.emitter.emit('change', { reason: 'drag', courtyardId: id });
  }

  /** 恢复自动布局（取消手动固定） */
  resetLayout(): void {
    for (const c of this.doc.courtyards) c.manual = false;
    this.snapshot = this.recompute('all');
    this.emitter.emit('change', { reason: 'layout' });
  }

  // ---------- 功能 8：开间/进深编辑，几何与标注同步、局部重排 ----------

  updateHouseDimensions(
    courtyardId: string,
    houseId: string,
    next: { bayWidth?: number; depth?: number; name?: string },
  ): void {
    const c = this.courtyard(courtyardId);
    if (!c) return;
    const house = c.houses.find((h) => h.id === houseId);
    if (!house) return;

    if (next.bayWidth !== undefined && next.bayWidth > 0) {
      house.bayWidth = Math.round(next.bayWidth);
      this.rescaleHouse(house, 'bay', house.bayWidth);
    }
    if (next.depth !== undefined && next.depth > 0) {
      house.depth = Math.round(next.depth);
      this.rescaleHouse(house, 'depth', house.depth);
    }
    if (next.name !== undefined) house.name = next.name;

    syncHouseDimensions(c, house);
    // 局部重排：只让相邻图版让位
    this.snapshot = this.recompute('layout', courtyardId);
    this.emitter.emit('change', { reason: 'house-edit', courtyardId });
  }

  /** 沿主轴按新尺寸缩放房屋多边形（以最小角为锚点） */
  private rescaleHouse(house: HouseFootprint, axis: 'bay' | 'depth', value: number): void {
    const b = polygonBounds(house.polygon);
    const sx = axis === 'bay' ? value / (b.w || 1) : 1;
    const sy = axis === 'depth' ? value / (b.h || 1) : 1;
    house.polygon = house.polygon.map((p) =>
      v(b.min.x + (p.x - b.min.x) * sx, b.min.y + (p.y - b.min.y) * sy),
    );
  }

  // ---------- 功能 9：村道纵坡分段 ----------

  addSlopeSegment(t0: number, t1: number, grade: number): SlopeSegment | null {
    const road = this.doc.road.centerline;
    if (road.length < 2 || Math.abs(t1 - t0) < 1e-4) return null;
    const seg = createSlopeSegment(road, t0, t1, grade);
    this.doc.road.slopeSegments.push(seg);
    assignSegmentToEntrances(seg, this.doc.courtyards);
    this.emitter.emit('change', { reason: 'slope' });
    return seg;
  }

  changeSlopeGrade(segmentId: string, grade: number): void {
    const seg = this.doc.road.slopeSegments.find((s) => s.id === segmentId);
    if (!seg) return;
    updateGrade(this.doc.road.centerline, seg, grade);
    assignSegmentToEntrances(seg, this.doc.courtyards);
    this.emitter.emit('change', { reason: 'slope' });
  }

  removeSlopeSegment(segmentId: string): void {
    this.doc.road.slopeSegments = this.doc.road.slopeSegments.filter((s) => s.id !== segmentId);
    for (const c of this.doc.courtyards) {
      for (const e of c.entrances) if (e.slopeId === segmentId) e.slopeId = undefined;
    }
    this.emitter.emit('change', { reason: 'slope' });
  }

  // ---------- 功能 7：持久化 ----------

  serialize(): string {
    return JSON.stringify(this.doc, null, 2);
  }

  replaceDocument(doc: SurveyDocument): void {
    this.doc = doc;
    this.selected.clear();
    this.snapshot = this.recompute('all');
    this.emitter.emit('change', { reason: 'load' });
  }

  /** 结构变化（导入新院落等）后的全量重算 */
  refreshAll(): void {
    this.snapshot = this.recompute('all');
    this.emitter.emit('change', { reason: 'structure' });
  }
}
