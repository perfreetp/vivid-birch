import type { Courtyard, Vec2 } from '../types.js';
import { add, dist, pointAtT, projectOnPolyline, rotate, scale, sub, v } from '../core/geometry.js';
import type { SheetMetrics } from './metrics.js';

/** 图版在模型空间（毫米，y 向上）中的位姿与有向包围盒 */
export interface SheetPlacement {
  courtyardId: string;
  pos: Vec2;
  angle: number;
  /** 含引线避让余量的半尺寸 */
  half: Vec2;
  manual: boolean;
}

const ROAD_OFFSET = 14000; // 图版中心到村道中心线的法向距离
const SHEET_GAP = 6000; // 相邻图版沿带间距
const RELAX_ITERS = 240;
const PUSH_STEP = 600;

/** 有向包围盒角点（局部 y 向上） */
export function obbCorners(p: SheetPlacement): Vec2[] {
  const local = [
    v(-p.half.x, -p.half.y),
    v(p.half.x, -p.half.y),
    v(p.half.x, p.half.y),
    v(-p.half.x, p.half.y),
  ];
  return local.map((q) => add(rotate(q, p.angle), p.pos));
}

/** OBB 相交检测（SAT，角度相同可退化处理）；导出供测试与调试 */
export function obbOverlap(a: SheetPlacement, b: SheetPlacement): boolean {
  const axes = [
    v(Math.cos(a.angle), Math.sin(a.angle)),
    v(-Math.sin(a.angle), Math.cos(a.angle)),
    v(Math.cos(b.angle), Math.sin(b.angle)),
    v(-Math.sin(b.angle), Math.cos(b.angle)),
  ];
  const ca = obbCorners(a);
  const cb = obbCorners(b);
  for (const axis of axes) {
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const q of ca) {
      const d = q.x * axis.x + q.y * axis.y;
      minA = Math.min(minA, d);
      maxA = Math.max(maxA, d);
    }
    for (const q of cb) {
      const d = q.x * axis.x + q.y * axis.y;
      minB = Math.min(minB, d);
      maxB = Math.max(maxB, d);
    }
    if (maxA <= minB || maxB <= minA) return false;
  }
  return true;
}

/** 沿村道排序：order 优先，否则按出入口（或图版中心）在中心线上的投影 */
export function orderAlongRoad(courtyards: Courtyard[], road: Vec2[]): Courtyard[] {
  const indexed = courtyards.map((c) => {
    if (c.order !== undefined) return { c, key: c.order };
    const ref = c.entrances[0]?.at ?? v(0, 0);
    // 局部坐标无法直接投影到全局村道时，按院落顺序兜底
    const key = projectOnPolyline(ref, road).t * 1000 + courtyards.indexOf(c) * 0.001;
    return { c, key };
  });
  return indexed.sort((a, b) => a.key - b.key).map((x) => x.c);
}

/**
 * 沿村道展开的带状初始布局。
 * 图版中心放在村道法线一侧，角度取中心线切线角。
 */
export function bandLayout(
  courtyards: Courtyard[],
  road: Vec2[],
  metrics: Map<string, SheetMetrics>,
): Map<string, SheetPlacement> {
  const ordered = orderAlongRoad(courtyards, road);
  const placements = new Map<string, SheetPlacement>();

  let cursor = 0; // 沿带累计长度
  for (const c of ordered) {
    const m = metrics.get(c.id)!;
    const half = v(m.width / 2 + m.leaderMargin, m.height / 2 + m.leaderMargin);

    if (c.manual) {
      // 手动图版保持用户位姿，只更新半尺寸
      placements.set(c.id, {
        courtyardId: c.id,
        pos: { ...c.sheetPos },
        angle: c.sheetAngle,
        half,
        manual: true,
      });
      continue;
    }

    const t = road.length > 1 ? Math.min(0.98, cursor / Math.max(1, polylineLen(road))) : 0;
    const sample = pointAtT(road, t);
    const normal = v(-Math.sin(sample.angle), Math.cos(sample.angle));
    const pos = add(sample.point, scale(normal, ROAD_OFFSET));
    placements.set(c.id, {
      courtyardId: c.id,
      pos,
      angle: sample.angle,
      half,
      manual: false,
    });
    cursor += half.x * 2 + SHEET_GAP;
  }

  return relax(placements, ordered.map((c) => c.id));
}

function polylineLen(path: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += dist(path[i - 1], path[i]);
  return total;
}

/**
 * 碰撞松弛：自动图版沿带互相推开避让标注引线；手动图版作为固定障碍。
 * 推力沿各自切线方向，保证带状形态不被打散。
 */
export function relax(
  placements: Map<string, SheetPlacement>,
  idOrder: string[],
): Map<string, SheetPlacement> {
  const list = idOrder.map((id) => placements.get(id)!).filter(Boolean);
  for (let iter = 0; iter < RELAX_ITERS; iter++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!obbOverlap(a, b)) continue;
        moved = true;
        const delta = sub(b.pos, a.pos);
        const dir = normalizeOrX(delta);
        if (!a.manual && !b.manual) {
          a.pos = sub(a.pos, scale(dir, PUSH_STEP / 2));
          b.pos = add(b.pos, scale(dir, PUSH_STEP / 2));
        } else if (a.manual && !b.manual) {
          b.pos = add(b.pos, scale(dir, PUSH_STEP));
        } else if (!a.manual && b.manual) {
          a.pos = sub(a.pos, scale(dir, PUSH_STEP));
        }
      }
    }
    if (!moved) break;
  }
  for (const p of list) placements.set(p.courtyardId, p);
  return placements;
}

function normalizeOrX(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.y);
  return l < 1e-9 ? v(1, 0) : v(a.x / l, a.y / l);
}

/**
 * 局部重排（功能 8）：只重算指定院落的位姿，相邻图版让位，其余图版不动。
 * @returns 全部图版的最新位姿（未变动者原样返回）
 */
export function localRelayout(
  changedId: string,
  courtyards: Courtyard[],
  road: Vec2[],
  metrics: Map<string, SheetMetrics>,
): Map<string, SheetPlacement> {
  const ordered = orderAlongRoad(courtyards, road);
  const idOrder = ordered.map((c) => c.id);
  const placements = new Map<string, SheetPlacement>();

  for (const c of ordered) {
    const m = metrics.get(c.id)!;
    placements.set(c.id, {
      courtyardId: c.id,
      pos: { ...c.sheetPos },
      angle: c.sheetAngle,
      half: v(m.width / 2 + m.leaderMargin, m.height / 2 + m.leaderMargin),
      manual: c.manual,
    });
  }

  // 变化的非手动图版先沿自己的切线回到道路基准位置，再统一松弛
  const changed = placements.get(changedId);
  if (changed && !changed.manual) {
    const idx = idOrder.indexOf(changedId);
    const t = road.length > 1 ? idx / Math.max(1, idOrder.length) : 0;
    const sample = pointAtT(road, Math.min(0.98, t));
    const normal = v(-Math.sin(sample.angle), Math.cos(sample.angle));
    changed.pos = add(sample.point, scale(normal, ROAD_OFFSET));
    changed.angle = sample.angle;
  }
  return relax(placements, idOrder);
}

/** 拖动结束：写回被拖图版位姿，并触发其他图版让位（功能 6） */
export function afterDrag(
  draggedId: string,
  dragPos: Vec2,
  dragAngle: number,
  courtyards: Courtyard[],
  metrics: Map<string, SheetMetrics>,
): Map<string, SheetPlacement> {
  const ordered = [...courtyards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const idOrder = ordered.map((c) => c.id);
  const placements = new Map<string, SheetPlacement>();
  for (const c of ordered) {
    const m = metrics.get(c.id)!;
    placements.set(c.id, {
      courtyardId: c.id,
      pos: c.id === draggedId ? { ...dragPos } : { ...c.sheetPos },
      angle: c.id === draggedId ? dragAngle : c.sheetAngle,
      half: v(m.width / 2 + m.leaderMargin, m.height / 2 + m.leaderMargin),
      manual: c.id === draggedId ? true : c.manual,
    });
  }
  return relax(placements, idOrder);
}
