import type { HeightField } from '../heightfield/types';
import { extractContours, type Polyline } from '../analytics/contours';
import { distanceXZ, type Vec3 } from '../geometry/vecMath';

export interface SnapTarget {
  kind: 'contour' | 'rig';
  id: string;
  point: Vec3;
  normal: Vec3;
  distance: number;
  meta?: { elevation?: number; rigName?: string };
}

export interface SnapThresholds {
  contour: number;
  rig: number;
}

export interface SnapQuery {
  point: Vec3;
  thresholds: SnapThresholds;
  enabled: { contour: boolean; rig: boolean };
  movingRigId?: string;
}

export interface SnapResult {
  point: Vec3;
  target: SnapTarget | null;
  snapped: boolean;
}

export interface RigSnapInfo {
  id: string;
  name: string;
  position: Vec3;
}

/**
 * 等高线空间索引：线段 bbox 均匀网格，吸附查询只扫局部 cell，O(局部线段)。
 * 按地形分析版本缓存重建（在 SceneController/worker 侧控制）。
 */
export class ContourIndex {
  readonly levels: number[];
  private readonly lines: Array<{ level: number; polyline: Polyline }>;
  private readonly cellSize: number;
  private readonly grid = new Map<string, number[]>();
  private readonly hf: HeightField;

  private constructor(
    hf: HeightField,
    lines: Array<{ level: number; polyline: Polyline }>,
    cellSize: number,
  ) {
    this.hf = hf;
    this.lines = lines;
    this.cellSize = cellSize;
    this.levels = [...new Set(lines.map((l) => l.level))];
    lines.forEach((entry, lineIdx) => {
      for (const p of entry.polyline) {
        const key = this.cellKey(p[0], p[2]);
        const list = this.grid.get(key);
        if (list) {
          if (!list.includes(lineIdx)) list.push(lineIdx);
        } else {
          this.grid.set(key, [lineIdx]);
        }
      }
    });
  }

  static build(hf: HeightField, levels: number[], contourResolution = 110): ContourIndex {
    const lines: Array<{ level: number; polyline: Polyline }> = [];
    for (const level of levels) {
      for (const polyline of extractContours(hf, level, contourResolution)) {
        if (polyline.length >= 2) lines.push({ level, polyline });
      }
    }
    const span = hf.bounds.maxX - hf.bounds.minX;
    const cellSize = span / 24;
    return new ContourIndex(hf, lines, cellSize);
  }

  private cellKey(x: number, z: number): string {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    return `${cx}:${cz}`;
  }

  /** 找距 (x,z) 最近的等高线点（ring 渐进扩张，覆盖整个阈值半径）。 */
  nearestContourPoint(point: Vec3, threshold: number): SnapTarget | null {
    const [px, , pz] = point;
    const centerCellX = Math.floor(px / this.cellSize);
    const centerCellZ = Math.floor(pz / this.cellSize);
    const maxRing = Math.ceil(threshold / this.cellSize);
    const candidateLines = new Set<number>();
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const list = this.grid.get(`${centerCellX + dx}:${centerCellZ + dz}`);
          if (list) for (const idx of list) candidateLines.add(idx);
        }
      }
    }

    let best: SnapTarget | null = null;
    for (const lineIdx of candidateLines) {
      const entry = this.lines[lineIdx];
      const hit = nearestPointOnPolyline(point, entry.polyline);
      if (hit.distance <= threshold && (!best || hit.distance < best.distance)) {
        const x = hit.point[0];
        const z = hit.point[2];
        best = {
          kind: 'contour',
          id: `contour-${entry.level.toFixed(2)}`,
          point: [x, this.hf.height(x, z), z],
          normal: this.hf.normal(x, z),
          distance: hit.distance,
          meta: { elevation: entry.level },
        };
      }
    }
    return best;
  }
}

function nearestPointOnPolyline(
  point: Vec3,
  polyline: Polyline,
): { point: Vec3; distance: number } {
  let bestDist = Infinity;
  let bestPoint: Vec3 = polyline[0];
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dz * dz;
    let t = len2 > 1e-12 ? ((point[0] - a[0]) * dx + (point[2] - a[2]) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = a[0] + t * dx;
    const qz = a[2] + t * dz;
    const d = Math.hypot(point[0] - qx, point[2] - qz);
    if (d < bestDist) {
      bestDist = d;
      bestPoint = [qx, a[1], qz];
    }
  }
  return { point: bestPoint, distance: bestDist };
}

/**
 * 纯函数吸附入口：机位优先级高于等高线；确定性、无引擎依赖，可单测。
 * 机位吸附用水平距离，命中后 y 由调用方按地形重采样（此处保留候选点 y）。
 */
export function snapPoint(
  query: SnapQuery,
  ctx: { contours: ContourIndex; rigs: RigSnapInfo[]; hf: HeightField },
): SnapResult {
  let rigHit: SnapTarget | null = null;
  if (query.enabled.rig) {
    for (const rig of ctx.rigs) {
      if (rig.id === query.movingRigId) continue;
      const d = distanceXZ(query.point, rig.position);
      if (d <= query.thresholds.rig && (!rigHit || d < rigHit.distance)) {
        rigHit = {
          kind: 'rig',
          id: rig.id,
          point: [...rig.position] as Vec3,
          normal: ctx.hf.normal(rig.position[0], rig.position[2]),
          distance: d,
          meta: { rigName: rig.name },
        };
      }
    }
  }

  let contourHit: SnapTarget | null = null;
  if (query.enabled.contour) {
    contourHit = ctx.contours.nearestContourPoint(query.point, query.thresholds.contour);
  }

  // 机位优先；否则取等高线
  const target = rigHit ?? contourHit;
  if (!target) {
    return { point: query.point, target: null, snapped: false };
  }
  return { point: target.point, target, snapped: true };
}
