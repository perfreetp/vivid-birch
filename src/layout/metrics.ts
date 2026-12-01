import type { Courtyard, Section, Vec2 } from '../types.js';
import { cumulativeLengths, polygonBounds, v } from '../core/geometry.js';

/** 图版上单个剖面的图框 */
export interface SectionFrame {
  sectionId: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dMin: number;
  zMin: number;
  /** 剖面数据坐标 (d,z) -> 图版局部坐标（y 向上） */
  toSheet: (q: Vec2) => Vec2;
}

/** 单个院落图版的量算结果（图版局部坐标，毫米，y 向上，原点在图框左下角） */
export interface SheetMetrics {
  courtyardId: string;
  width: number;
  height: number;
  planFrame: { x: number; y: number; w: number; h: number };
  planMin: Vec2;
  planMax: Vec2;
  sectionFrames: SectionFrame[];
  tableFrame: { x: number; y: number; w: number; h: number };
  /** 测绘坐标 -> 平面图框坐标 */
  planToSheet: (p: Vec2) => Vec2;
  /** 避让引线的外包余量（毫米），松弛时并入 OBB */
  leaderMargin: number;
}

const MARGIN = 2500;
const PLAN_PAD = 3000; // 平面内容到图框边距，容纳外移尺寸
const SECTION_GAP = 2000;
const TABLE_H = 2200;
const TITLE_H = 1200;

function sectionRange(sec: Section): { dMin: number; dMax: number; zMin: number; zMax: number } {
  const all = [...sec.ground, ...sec.roof, ...sec.platform];
  let dMin = Infinity, dMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (const p of all) {
    dMin = Math.min(dMin, p.d);
    dMax = Math.max(dMax, p.d);
    zMin = Math.min(zMin, p.z);
    zMax = Math.max(zMax, p.z);
  }
  if (!Number.isFinite(dMin)) { dMin = 0; dMax = 1; zMin = 0; zMax = 1; }
  return { dMin, dMax, zMin, zMax };
}

/**
 * 计算院落图版量算。
 * @param datumZ 全部院落共用的高程基准（最低室外地坪），保证剖面跨院落对齐
 */
export function computeSheetMetrics(c: Courtyard, datumZ: number): SheetMetrics {
  const planPoints = [
    ...c.walls.flatMap((w) => w.path),
    ...c.houses.flatMap((h) => h.polygon),
    ...c.steps.flatMap((s) => s.path),
    ...c.entrances.map((e) => e.at),
    ...c.sectionLines.flatMap((l) => [l.from, l.to]),
  ];
  const pb = polygonBounds(planPoints.length ? planPoints : [v(0, 0), v(1000, 1000)]);
  const planW = pb.w + PLAN_PAD * 2;
  const planH = pb.h + PLAN_PAD * 2;

  // 剖面图框
  const frames: SectionFrame[] = [];
  let sectionBandH = 0;
  let frameX = MARGIN;
  const frameY0 = MARGIN + TABLE_H + SECTION_GAP;
  for (const sec of c.sections) {
    const r = sectionRange(sec);
    const fw = Math.max(planW, r.dMax - r.dMin + PLAN_PAD * 2);
    const fh = Math.max(3500, r.zMax - datumZ + PLAN_PAD * 2);
    const frame: SectionFrame = {
      sectionId: sec.id,
      label: sec.label,
      x: frameX,
      y: frameY0,
      w: fw,
      h: fh,
      dMin: r.dMin,
      zMin: r.zMin,
      toSheet: (q) =>
        v(
          frameX + PLAN_PAD + (q.x - r.dMin),
          frameY0 + fh - PLAN_PAD - (q.y - datumZ),
        ),
    };
    frames.push(frame);
    frameX += fw + SECTION_GAP;
    sectionBandH = Math.max(sectionBandH, fh);
  }

  const sectionsRowW = Math.max(planW, frameX - MARGIN - (frames.length ? SECTION_GAP : 0));
  const width = Math.max(planW, sectionsRowW) + MARGIN * 2;
  const planFrameY = frameY0 + (frames.length ? sectionBandH + SECTION_GAP : 0);
  const height = planFrameY + planH + TITLE_H + MARGIN;

  const planFrame = { x: MARGIN, y: planFrameY, w: planW, h: planH };

  const tableFrame = { x: MARGIN, y: MARGIN, w: width - MARGIN * 2, h: TABLE_H };

  return {
    courtyardId: c.id,
    width,
    height,
    planFrame,
    planMin: pb.min,
    planMax: pb.max,
    sectionFrames: frames,
    tableFrame,
    planToSheet: (p) =>
      v(
        planFrame.x + PLAN_PAD + (p.x - pb.min.x),
        planFrame.y + PLAN_PAD + (p.y - pb.min.y),
      ),
    leaderMargin: 2800,
  };
}

/** 全部院落的统一高程基准：最低室外地坪 */
export function globalDatum(courtyards: Courtyard[]): number {
  let z = Infinity;
  for (const c of courtyards) {
    for (const s of c.sections) {
      for (const p of s.ground) z = Math.min(z, p.z);
    }
  }
  return Number.isFinite(z) ? z : 0;
}

/** 剖面水平长度（毫米），用于无数据时的占位估算 */
export function sectionLength(sec: Section): number {
  const acc = cumulativeLengths(sec.ground.map((p) => v(p.d, p.z)));
  return acc[acc.length - 1] ?? 0;
}
