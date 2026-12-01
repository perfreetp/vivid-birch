import type { Vec2 } from '../types.js';

export const v = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => len(sub(a, b));

export function normalize(a: Vec2): Vec2 {
  const l = len(a);
  return l < 1e-9 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
}

export function angleOf(a: Vec2): number {
  return Math.atan2(a.y, a.x);
}

/** 旋转向量（弧度） */
export function rotate(a: Vec2, ang: number): Vec2 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}

export function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function polygonBounds(poly: Vec2[]): { min: Vec2; max: Vec2; w: number; h: number } {
  const min = { x: Infinity, y: Infinity };
  const max = { x: -Infinity, y: -Infinity };
  for (const p of poly) {
    min.x = Math.min(min.x, p.x);
    min.y = Math.min(min.y, p.y);
    max.x = Math.max(max.x, p.x);
    max.y = Math.max(max.y, p.y);
  }
  return { min, max, w: max.x - min.x, h: max.y - min.y };
}

export function pathBounds(path: Vec2[]): { min: Vec2; max: Vec2; w: number; h: number } {
  return polygonBounds(path);
}

/** 点到线段最近点 */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < 1e-9 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2));
  return { point: lerp(a, b, t), t };
}

/** 点到折线的最近点与所在段索引 */
export function closestOnPolyline(p: Vec2, path: Vec2[]): { point: Vec2; segIndex: number; t: number; d: number } {
  let best = { point: path[0], segIndex: 0, t: 0, d: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const r = closestOnSegment(p, path[i], path[i + 1]);
    const d = dist(p, r.point);
    if (d < best.d) best = { ...r, segIndex: i, d };
  }
  return best;
}

/** 点在多边形内（含边界） */
export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 线段与线段相交，返回交点（含端点），无交返回 null */
export function segmentIntersection(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): Vec2 | null {
  const d1 = sub(p2, p1);
  const d2 = sub(p4, p3);
  const denom = cross(d1, d2);
  if (Math.abs(denom) < 1e-9) return null;
  const t = cross(sub(p3, p1), d2) / denom;
  const u = cross(sub(p3, p1), d1) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return lerp(p1, p2, t);
}

/** 线段与多边形边界的全部交点（按沿 p1->p2 的参数排序） */
export function segmentPolygonIntersections(p1: Vec2, p2: Vec2, poly: Vec2[]): Array<{ point: Vec2; t: number }> {
  const out: Array<{ point: Vec2; t: number }> = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const hit = segmentIntersection(p1, p2, a, b);
    if (hit) {
      const l = dist(p2, p1) || 1;
      out.push({ point: hit, t: dist(p1, hit) / l });
    }
  }
  out.sort((a, b) => a.t - b.t);
  // 去重（顶点处相邻边重复命中）
  const dedup: Array<{ point: Vec2; t: number }> = [];
  for (const r of out) {
    if (!dedup.length || Math.abs(r.t - dedup[dedup.length - 1].t) > 1e-6) dedup.push(r);
  }
  return dedup;
}

/** 折线累计长度表 */
export function cumulativeLengths(path: Vec2[]): number[] {
  const acc = [0];
  for (let i = 1; i < path.length; i++) acc.push(acc[i - 1] + dist(path[i - 1], path[i]));
  return acc;
}

/** 按参数 t(0~1) 取折线上的点与切线角 */
export function pointAtT(path: Vec2[], t: number): { point: Vec2; angle: number } {
  const acc = cumulativeLengths(path);
  const total = acc[acc.length - 1] || 1;
  const target = Math.min(1, Math.max(0, t)) * total;
  for (let i = 1; i < acc.length; i++) {
    if (acc[i] >= target - 1e-9) {
      const segLen = acc[i] - acc[i - 1] || 1;
      const lt = (target - acc[i - 1]) / segLen;
      return { point: lerp(path[i - 1], path[i], lt), angle: angleOf(sub(path[i], path[i - 1])) };
    }
  }
  const last = path.length - 1;
  return { point: path[last], angle: angleOf(sub(path[last], path[Math.max(0, last - 1)])) };
}

/** 点在折线上的投影参数 t（按长度比例） */
export function projectOnPolyline(p: Vec2, path: Vec2[]): { t: number; point: Vec2; angle: number } {
  const r = closestOnPolyline(p, path);
  const acc = cumulativeLengths(path);
  const total = acc[acc.length - 1] || 1;
  const segLen = acc[r.segIndex + 1] - acc[r.segIndex] || 1;
  const along = acc[r.segIndex] + segLen * r.t;
  const ang = angleOf(sub(path[r.segIndex + 1], path[r.segIndex]));
  return { t: along / total, point: r.point, angle: ang };
}

/** 两条折线的最近距离 */
export function polylineDistance(a: Vec2[], b: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      for (const p of [a[i], a[i + 1]]) {
        best = Math.min(best, dist(p, closestOnSegment(p, b[j], b[j + 1]).point));
      }
      for (const p of [b[j], b[j + 1]]) {
        best = Math.min(best, dist(p, closestOnSegment(p, a[i], a[i + 1]).point));
      }
    }
  }
  return best;
}

/** 矩形多边形（轴对齐）角点 */
export function rectPolygon(x: number, y: number, w: number, h: number): Vec2[] {
  return [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h)];
}

/** 线段长度 */
export function segmentLength(a: Vec2, b: Vec2): number {
  return dist(a, b);
}

/** 生成短 uid */
let uidCounter = 0;
export function uid(prefix = 'id'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}`;
}

/** 毫米 -> 米文本 */
export function mmText(mm: number): string {
  return String(Math.round(mm));
}

/** 坡度百分比文本 */
export function gradeText(grade: number): string {
  return `${grade >= 0 ? '+' : ''}${grade.toFixed(1)}%`;
}
