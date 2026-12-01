import type { Courtyard, DimensionRecord, HouseFootprint, Vec2 } from '../types.js';
import {
  closestOnPolyline,
  polygonBounds,
  rotate,
  segmentPolygonIntersections,
  sub,
  v,
} from '../core/geometry.js';
import type { SheetMetrics } from './metrics.js';

/**
 * 窄院判定阈值：当被注线段到外包边界的净距小于此值，
 * 认为院墙进深较窄，尺寸线自动外移到更大的偏移档。
 */
const NARROW_GAP = 1800;
const OFFSET_STEPS = [350, 900, 1600, 2400, 3300, 4400, 5600, 7000];

/** 尺寸界线的外移法线方向（局部测绘坐标，y 向上） */
function dimNormal(rec: DimensionRecord): Vec2 {
  return rec.orientation === 'horizontal' ? v(0, -1) : v(-1, 0);
}

/**
 * 计算尺寸线实际偏移（功能 5 的自动外移）。
 * 沿外移法线方向计算被注点到院墙外边界的净距：
 * 净距小于阈值即判定为院墙进深较窄，逐级加大偏移，让尺寸线落到图元之外。
 */
export function resolveDimensionOffset(rec: DimensionRecord, c: Courtyard): number {
  const outer = polygonBounds([
    ...c.walls.flatMap((w) => w.path),
    ...c.houses.flatMap((h) => h.polygon),
    ...c.steps.flatMap((s) => s.path),
  ]);
  const mid = v((rec.from.x + rec.to.x) / 2, (rec.from.y + rec.to.y) / 2);

  // 沿外移方向（水平尺寸向 y 负、竖直尺寸向 x 负）到院墙外边界的净距
  const clearance = rec.orientation === 'horizontal'
    ? mid.y - outer.min.y
    : mid.x - outer.min.x;

  // 院墙进深：外边界在标注方向上的总跨度
  const span = rec.orientation === 'horizontal' ? outer.h : outer.w;

  let chosen = rec.offset;
  // 净距不足（被注线段贴边或在窄院内）即触发外移
  if (clearance < NARROW_GAP) {
    // 尺寸线越过外边界并保留 600mm 标注空档；
    // 进深越小的院落，外移量越小，但都保证落在院墙之外。
    const target = clearance + span + 600;
    const stepped = OFFSET_STEPS.find((o) => o > target) ?? target;
    chosen = Math.max(chosen, stepped);
  }
  return chosen;
}

/** 尺寸线两端点（应用外移后的偏移） */
export function dimensionLineEnds(
  rec: DimensionRecord,
  c: Courtyard,
): { p1: Vec2; p2: Vec2; labelAt: Vec2; offset: number } {
  const offset = resolveDimensionOffset(rec, c);
  const n = dimNormal(rec);
  const shift = v(n.x * offset, n.y * offset);
  const p1 = v(rec.from.x + shift.x, rec.from.y + shift.y);
  const p2 = v(rec.to.x + shift.x, rec.to.y + shift.y);
  return {
    p1,
    p2,
    labelAt: v((p1.x + p2.x) / 2, (p1.y + p2.y) / 2),
    offset,
  };
}

/** 收集院落中可遮挡引线的实体面（房屋多边形 + 墙厚条带），坐标为图版局部坐标 */
function obstaclePolygons(c: Courtyard, toSheet: (p: Vec2) => Vec2): Vec2[][] {
  const polys: Vec2[][] = c.houses.map((h) => h.polygon.map(toSheet));
  for (const wall of c.walls) {
    const half = wall.thickness / 2;
    const left: Vec2[] = [];
    const right: Vec2[] = [];
    for (let i = 0; i < wall.path.length; i++) {
      const prev = wall.path[Math.max(0, i - 1)];
      const next = wall.path[Math.min(wall.path.length - 1, i + 1)];
      const d = sub(next, prev);
      const l = Math.hypot(d.x, d.y) || 1;
      const n = v(-d.y / l, d.x / l);
      left.push(toSheet(v(wall.path[i].x + n.x * half, wall.path[i].y + n.y * half)));
      right.push(toSheet(v(wall.path[i].x - n.x * half, wall.path[i].y - n.y * half)));
    }
    polys.push([...left, ...right.reverse()]);
  }
  return polys;
}

export interface HoleCutResult {
  holes: Array<{ from: Vec2; to: Vec2 }>;
  /** 挖孔后实际绘制的可见线段（孔洞之外的分段） */
  visibleSegments: Array<{ from: Vec2; to: Vec2 }>;
  active: boolean;
}

function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * 引线布尔挖孔（功能 5）。输入输出均为同一坐标空间（图版局部坐标，毫米）。
 * 引线穿过房屋/墙厚面时，用线段-多边形求交得到内部区间作为孔洞，
 * 引线只画孔洞外的分段；孔洞区间持久化到文档（功能 7）。
 */
export function cutLeaderHoles(from: Vec2, to: Vec2, obstacles: Vec2[][]): HoleCutResult {
  const intervals: Array<{ t0: number; t1: number }> = [];
  for (const poly of obstacles) {
    const hits = segmentPolygonIntersections(from, to, poly);
    const pts = hits.map((h) => h.t);
    const insideStart = pointInPolygon(from, poly);
    if (insideStart && pts.length) {
      intervals.push({ t0: 0, t1: pts[0] });
      for (let i = 1; i + 1 < pts.length; i += 2) {
        intervals.push({ t0: pts[i], t1: pts[i + 1] });
      }
    } else {
      for (let i = 0; i + 1 < pts.length; i += 2) {
        intervals.push({ t0: pts[i], t1: pts[i + 1] });
      }
    }
  }
  intervals.sort((a, b) => a.t0 - b.t0);
  const merged: Array<{ t0: number; t1: number }> = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv.t0 <= last.t1) last.t1 = Math.max(last.t1, iv.t1);
    else merged.push({ ...iv });
  }

  const at = (t: number): Vec2 =>
    v(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
  const holes = merged.map((iv) => ({ from: at(iv.t0), to: at(iv.t1) }));
  const visible: Array<{ from: Vec2; to: Vec2 }> = [];
  let cursor = 0;
  for (const iv of merged) {
    if (iv.t0 > cursor) visible.push({ from: at(cursor), to: at(iv.t0) });
    cursor = Math.max(cursor, iv.t1);
  }
  if (cursor < 1) visible.push({ from: at(cursor), to: at(1) });
  return { holes, visibleSegments: visible, active: merged.length > 0 };
}

/**
 * 重算某院落全部平面-剖面引线的终点与孔洞（功能 4/5）。
 * 全部计算在图版局部坐标（毫米，y 向上）进行，孔洞随文档持久化。
 */
export function recomputeLinks(c: Courtyard, metrics: SheetMetrics): void {
  const toSheet = metrics.planToSheet;
  const obstacles = obstaclePolygons(c, toSheet);
  for (const link of c.links) {
    const line = c.sectionLines.find((l) => l.id === link.sectionLineId);
    if (!line) continue;
    const frame = metrics.sectionFrames.find((f) => f.sectionId === line.sectionId);
    if (!frame) continue;
    const fromSheet = toSheet(link.from);
    // 终点取剖面图框靠平面一侧（顶边）中点
    const toSheetPt = v(frame.x + frame.w / 2, frame.y + frame.h);
    const cut = cutLeaderHoles(fromSheet, toSheetPt, obstacles);
    link.from = { ...link.from }; // 保持平面起点（测绘坐标）不变
    link.to = toSheetPt;
    link.holes = cut.holes;
    link.holesActive = cut.active;
  }
}

/** 房屋几何变化后，联动更新关联尺寸文字与界线点（功能 8） */
export function syncHouseDimensions(c: Courtyard, house: HouseFootprint): void {
  const b = polygonBounds(house.polygon);
  for (const dim of c.dimensions) {
    if (dim.linkedHouseId !== house.id) continue;
    if (dim.linkedAxis === 'bay') {
      dim.from = v(b.min.x, dim.from.y);
      dim.to = v(b.max.x, dim.to.y);
      dim.text = String(house.bayWidth);
    } else {
      dim.from = v(dim.from.x, b.min.y);
      dim.to = v(dim.to.x, b.max.y);
      dim.text = String(house.depth);
    }
  }
  // 剖面中关联该房屋的水平尺寸随进深同步
  for (const sec of c.sections) {
    for (const sd of sec.dimensions) {
      if (sd.linkedHouseId !== house.id) continue;
      sd.to = v(sd.from.x + house.depth, sd.to.y);
      sd.text = String(house.depth);
    }
  }
}

/** 踏步与最近院墙的间距，供界面提示窄院情况 */
export function stepWallGap(c: Courtyard): number {
  let best = Infinity;
  for (const step of c.steps) {
    for (const wall of c.walls) {
      for (const p of step.path) {
        best = Math.min(best, closestOnPolyline(p, wall.path).d);
      }
    }
  }
  return best === Infinity ? -1 : best;
}

/** 图版局部坐标（y 向上）转模型坐标（y 向上），按图版角度旋转后平移 */
export function sheetToModel(p: Vec2, sheetPos: Vec2, angle: number): Vec2 {
  return v(
    sheetPos.x + rotate(p, angle).x,
    sheetPos.y + rotate(p, angle).y,
  );
}

/** 模型坐标到某图版局部坐标（命中测试用） */
export function modelToSheet(p: Vec2, sheetPos: Vec2, angle: number): Vec2 {
  const local = sub(p, sheetPos);
  return rotate(local, -angle);
}
