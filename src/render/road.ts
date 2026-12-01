import paper from 'paper';
import type { SurveyDocument, Vec2 } from '../types.js';
import { PALETTE, STROKE } from './palette.js';
import { makeSlopeArrow, makeText } from './symbols.js';
import { pointAtT } from '../core/geometry.js';
import { segmentMidpoint } from '../layout/slope.js';

const pt = (x: number, y: number): paper.Point => new paper.Point(x, y);

/** 村道层：中心线（虚线带）、纵坡分段箭头、坡度标签（功能 9） */
export function renderRoad(doc: SurveyDocument): paper.Group {
  const g = new paper.Group();
  g.data.kind = 'road-layer';
  const road = doc.road.centerline;

  // 道路淡色带
  if (road.length >= 2) {
    const band = new paper.Path({
      segments: road.map((p) => pt(p.x, -p.y)),
      strokeColor: new paper.Color(PALETTE.roadFill),
      strokeWidth: 4200,
      strokeCap: 'round',
      strokeJoin: 'round',
    });
    g.addChild(band);

    const center = new paper.Path({
      segments: road.map((p) => pt(p.x, -p.y)),
      strokeColor: new paper.Color(PALETTE.road),
      strokeWidth: STROKE.road,
      dashArray: [600, 400],
    });
    center.data.kind = 'road-centerline';
    g.addChild(center);
  }

  // 纵坡分段箭头
  for (const seg of doc.road.slopeSegments) {
    const mid = segmentMidpoint(road, seg);
    const arrow = makeSlopeArrow(mid.point, mid.angle, seg.grade);
    arrow.data.kind = 'slope-segment';
    arrow.data.slopeId = seg.id;
    g.addChild(arrow);

    // 分段端点刻度
    for (const t of [seg.t0, seg.t1]) {
      const r = pointAtT(road, t);
      const n = { x: -Math.sin(r.angle), y: Math.cos(r.angle) };
      const tick = new paper.Path.Line(
        pt(r.point.x + n.x * 2400, -(r.point.y + n.y * 2400)),
        pt(r.point.x - n.x * 2400, -(r.point.y - n.y * 2400)),
      );
      tick.strokeColor = new paper.Color(PALETTE.slope);
      tick.strokeWidth = STROKE.medium;
      g.addChild(tick);
    }
  }

  if (road.length) {
    g.addChild(
      makeText('村道中心线', { x: road[0].x, y: road[0].y + 3500 }, 360, {
        color: PALETTE.road,
        bold: true,
      }),
    );
  }
  return g;
}

/** 纵坡分段拖出过程中的预览箭头 */
export function renderSlopePreview(
  road: Vec2[],
  t0: number,
  t1: number,
  grade: number,
): paper.Group {
  const g = new paper.Group();
  const a = pointAtT(road, t0);
  const b = pointAtT(road, t1);
  const line = new paper.Path.Line(pt(a.point.x, -a.point.y), pt(b.point.x, -b.point.y));
  line.strokeColor = new paper.Color(PALETTE.preview);
  line.strokeWidth = STROKE.slope;
  line.dashArray = [500, 350];
  g.addChild(line);
  const mid = pointAtT(road, (t0 + t1) / 2);
  g.addChild(makeSlopeArrow(mid.point, mid.angle, grade));
  return g;
}
