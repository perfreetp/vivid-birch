import paper from 'paper';
import { PALETTE, STROKE, TEXT_SIZE, FONT } from './palette.js';
import { gradeText } from '../core/geometry.js';

type P = paper.Point;
const pt = (x: number, y: number): P => new paper.Point(x, y);

/** 通用文本（图版局部坐标，y 向上；内部完成 y 翻转） */
export function makeText(
  content: string,
  at: { x: number; y: number },
  size: number = TEXT_SIZE.label,
  opts: { color?: string; bold?: boolean; anchor?: 'center' | 'left' } = {},
): paper.Group {
  const g = new paper.Group();
  const text = new paper.PointText(pt(at.x, -at.y));
  text.content = content;
  text.fontSize = size;
  text.fontFamily = FONT;
  text.fillColor = new paper.Color(opts.color ?? PALETTE.text);
  if (opts.bold) text.fontWeight = 'bold';
  text.justification = opts.anchor === 'left' ? 'left' : 'center';
  g.addChild(text);
  return g;
}

function line(a: { x: number; y: number }, b: { x: number; y: number }, color: string, width: number): paper.Path.Line {
  const l = new paper.Path.Line(pt(a.x, -a.y), pt(b.x, -b.y));
  l.strokeColor = new paper.Color(color);
  l.strokeWidth = width;
  return l;
}

/**
 * 出入口符号（功能 3）：沿院墙走向自动旋转。
 * 由「门洞缺口 + 垂直于院墙的入口箭头 + 门扇开启线」组成，局部 x 轴对齐院墙走向。
 */
export function makeEntranceSymbol(
  at: { x: number; y: number },
  wallAngle: number,
  width: number,
  slopeGrade?: number,
): paper.Group {
  const g = new paper.Group();
  const s = width;
  // 门洞（沿墙方向的双线缺口标记）
  g.addChild(line({ x: -s / 2, y: 0 }, { x: s / 2, y: 0 }, PALETTE.entrance, STROKE.medium));
  // 入口箭头：垂直院墙向外（局部 +y），三角箭头
  const arrowLen = s * 0.9;
  const shaft = line({ x: 0, y: 0 }, { x: 0, y: arrowLen }, PALETTE.entrance, STROKE.medium);
  g.addChild(shaft);
  const head = new paper.Path({
    segments: [
      pt(0, -(arrowLen + 260)),
      pt(-220, -arrowLen + 60),
      pt(220, -arrowLen + 60),
    ],
    closed: true,
    fillColor: new paper.Color(PALETTE.entrance),
  });
  g.addChild(head);
  // 门扇开启线（90 度开启弧的简化直线）
  const leaf = line({ x: 0, y: 0 }, { x: s / 2, y: 0 }, PALETTE.entrance, STROKE.thin);
  leaf.dashArray = [120, 90];
  g.addChild(leaf);

  if (slopeGrade !== undefined) {
    const tag = makeText(gradeText(slopeGrade), { x: 0, y: arrowLen + 700 }, TEXT_SIZE.small, {
      color: PALETTE.slopeTag,
      bold: true,
    });
    g.addChild(tag);
  }

  // paper 坐标 y 向下：wallAngle 为 y 向上坐标系角度，取负
  g.position = pt(at.x, -at.y);
  g.rotation = (-wallAngle * 180) / Math.PI;
  return g;
}

/** 剖切符号：两端粗短线 + 编号 */
export function makeSectionLine(
  from: { x: number; y: number },
  to: { x: number; y: number },
  label: string,
): paper.Group {
  const g = new paper.Group();
  g.addChild(line(from, to, PALETTE.sectionLine, STROKE.thin));
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;
  const tick = 500;
  for (const end of [from, to]) {
    g.addChild(
      line(
        { x: end.x - nx * tick, y: end.y - ny * tick },
        { x: end.x + nx * tick, y: end.y + ny * tick },
        PALETTE.sectionLine,
        STROKE.medium,
      ),
    );
  }
  g.addChild(makeText(label, { x: to.x + nx * 900, y: to.y + ny * 900 }, TEXT_SIZE.small, {
    color: PALETTE.sectionLine,
    bold: true,
  }));
  return g;
}

/** 尺寸标注：尺寸线 + 两端 45° 斜刻度 + 界线 + 文字（图版/测绘坐标，y 向上） */
export function makeDimension(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  witness1: { x: number; y: number },
  witness2: { x: number; y: number },
  text: string,
): paper.Group {
  const g = new paper.Group();
  g.addChild(line(witness1, p1, PALETTE.dimension, STROKE.thin));
  g.addChild(line(witness2, p2, PALETTE.dimension, STROKE.thin));
  g.addChild(line(p1, p2, PALETTE.dimension, STROKE.thin));
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const tick = 220;
  for (const p of [p1, p2]) {
    g.addChild(
      line(
        { x: p.x - ux * tick + uy * tick, y: p.y - uy * tick - ux * tick },
        { x: p.x + ux * tick - uy * tick, y: p.y + uy * tick + ux * tick },
        PALETTE.dimension,
        STROKE.thin,
      ),
    );
  }
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  g.addChild(makeText(text, { x: mid.x, y: mid.y + 380 }, TEXT_SIZE.dim, { color: PALETTE.dimension }));
  return g;
}

/**
 * 村道纵坡箭头（功能 9，模型空间）：沿道路切线的双向箭头 + 坡度标签。
 * 输入坐标为模型空间（y 向上）。
 */
export function makeSlopeArrow(
  at: { x: number; y: number },
  angle: number,
  grade: number,
): paper.Group {
  const g = new paper.Group();
  const L = 3600;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const a = { x: at.x - ux * L, y: at.y - uy * L };
  const b = { x: at.x + ux * L, y: at.y + uy * L };
  g.addChild(line(a, b, PALETTE.slope, STROKE.slope));
  // 两端箭头（y 翻转由 line/多边形统一处理）
  for (const [end, sgn] of [[b, 1], [a, -1]] as const) {
    const px = -uy;
    const py = ux;
    const head = new paper.Path({
      segments: [
        pt(end.x, -end.y),
        pt(end.x - sgn * ux * 700 + px * 320, -(end.y - sgn * uy * 700 + py * 320)),
        pt(end.x - sgn * ux * 700 - px * 320, -(end.y - sgn * uy * 700 - py * 320)),
      ],
      closed: true,
      fillColor: new paper.Color(PALETTE.slope),
    });
    g.addChild(head);
  }
  g.addChild(makeText(gradeText(grade), { x: at.x, y: at.y + 900 }, TEXT_SIZE.label, {
    color: PALETTE.slopeTag,
    bold: true,
  }));
  return g;
}

/** 踏步符号：沿踏步走向画 count 条平行踢面线 */
export function makeStepSymbol(
  path: Array<{ x: number; y: number }>,
  count: number,
  tread: number,
): paper.Group {
  const g = new paper.Group();
  const a = path[0];
  const b = path[path.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const px = -uy;
  const py = ux;
  const width = tread * count;
  for (let i = 0; i <= count; i++) {
    const cx = a.x + ux * (tread * i);
    const cy = a.y + uy * (tread * i);
    g.addChild(
      line(
        { x: cx - px * width * 0.25, y: cy - py * width * 0.25 },
        { x: cx + px * width * 0.25, y: cy + py * width * 0.25 },
        PALETTE.step,
        STROKE.thin,
      ),
    );
  }
  return g;
}

/** 引线（含孔洞分段）：visible 分段实线，孔洞处不绘制（视觉镂空） */
export function makeLeader(
  visible: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }>,
): paper.Group {
  const g = new paper.Group();
  for (const seg of visible) {
    const l = line(seg.from, seg.to, PALETTE.leader, STROKE.thin);
    g.addChild(l);
  }
  return g;
}

/** 引线端点圆点 */
export function makeDot(at: { x: number; y: number }, color: string, r = 180): paper.Path.Circle {
  const c = new paper.Path.Circle(pt(at.x, -at.y), r);
  c.fillColor = new paper.Color(color);
  return c;
}
