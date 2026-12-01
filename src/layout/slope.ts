import type { Courtyard, SlopeSegment, Vec2 } from '../types.js';
import { cumulativeLengths, dist, pointAtT, projectOnPolyline, uid, v } from '../core/geometry.js';

/** 由坡度与段长推导高差（毫米）：rise = grade% × length */
export function segmentRise(grade: number, length: number): number {
  return (grade / 100) * length;
}

/** 分段的实际长度（毫米） */
export function segmentLength(road: Vec2[], seg: SlopeSegment): number {
  const total = polylineLength(road);
  return total * (seg.t1 - seg.t0);
}

export function polylineLength(path: Vec2[]): number {
  const acc = cumulativeLengths(path);
  return acc[acc.length - 1] ?? 0;
}

/**
 * 在村道中心线上拉出纵坡分段（功能 9）。
 * @param t0 起点参数、t1 终点参数（自动纠正方向）
 * @param grade 坡度百分比
 */
export function createSlopeSegment(
  road: Vec2[],
  t0: number,
  t1: number,
  grade: number,
): SlopeSegment {
  const lo = Math.min(t0, t1);
  const hi = Math.max(t0, t1);
  const length = polylineLength(road) * (hi - lo);
  return {
    id: uid('slope'),
    t0: lo,
    t1: hi,
    grade,
    rise: Math.round(segmentRise(grade, length)),
  };
}

/** 坡度变更后重算高差 */
export function updateGrade(road: Vec2[], seg: SlopeSegment, grade: number): void {
  seg.grade = grade;
  seg.rise = Math.round(segmentRise(grade, segmentLength(road, seg)));
}

/** 分段中点在中心线上的位置与切线角（渲染纵坡箭头用） */
export function segmentMidpoint(
  road: Vec2[],
  seg: SlopeSegment,
): { point: Vec2; angle: number; length: number } {
  const t = (seg.t0 + seg.t1) / 2;
  const r = pointAtT(road, t);
  return { ...r, length: segmentLength(road, seg) };
}

/**
 * 把纵坡分段关联到对应院落的出入口：
 * 取分段中点参数处、带状次序最接近的院落，挂到其第一个出入口。
 * 返回受影响院落 id。
 */
export function assignSegmentToEntrances(
  seg: SlopeSegment,
  courtyards: Courtyard[],
): string | null {
  const midT = (seg.t0 + seg.t1) / 2;
  const ordered = [...courtyards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!ordered.length) return null;
  const idx = Math.min(ordered.length - 1, Math.round(midT * (ordered.length - 1)));
  const target = ordered[idx];

  // 先清除其他院落出入口对该分段的引用
  for (const c of courtyards) {
    for (const e of c.entrances) {
      if (e.slopeId === seg.id) e.slopeId = undefined;
    }
  }
  const ent = target.entrances[0];
  if (ent) ent.slopeId = seg.id;
  return target.id;
}

/** 查找某出入口关联的分段 */
export function slopeForEntrance(
  entranceId: string,
  c: Courtyard,
  segments: SlopeSegment[],
): SlopeSegment | undefined {
  const ent = c.entrances.find((e) => e.id === entranceId);
  return segments.find((s) => s.id === ent?.slopeId);
}

/** 工具：根据模型空间点求中心线参数 t（拖出分段的交互用） */
export function tAtModelPoint(p: Vec2, road: Vec2[]): number {
  return projectOnPolyline(p, road).t;
}

/** 沿中心线等距偏移一点（绘制箭头端点用） */
export function pointAlongNormal(road: Vec2[], t: number, offset: number): Vec2 {
  const r = pointAtT(road, t);
  const n = v(-Math.sin(r.angle), Math.cos(r.angle));
  return v(r.point.x + n.x * offset, r.point.y + n.y * offset);
}

export { dist };
