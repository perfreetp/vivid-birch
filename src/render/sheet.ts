import paper from 'paper';
import type { Courtyard, SurveyDocument } from '../types.js';
import { PALETTE, STROKE, TEXT_SIZE, FONT } from './palette.js';
import {
  makeDimension,
  makeDot,
  makeEntranceSymbol,
  makeLeader,
  makeSectionLine,
  makeStepSymbol,
  makeText,
} from './symbols.js';
import type { SheetMetrics } from '../layout/metrics.js';
import { cutLeaderHoles, dimensionLineEnds } from '../layout/dimension.js';
import { mmText } from '../core/geometry.js';

const pt = (x: number, y: number): paper.Point => new paper.Point(x, y);

function paperPath(sheetPts: Array<{ x: number; y: number }>, closed: boolean): paper.Path {
  const p = new paper.Path({
    segments: sheetPts.map((q) => pt(q.x, -q.y)),
    closed,
  });
  return p;
}

/** 渲染单个院落图版，返回带交互标记的 paper.Group */
export function renderSheet(
  doc: SurveyDocument,
  c: Courtyard,
  m: SheetMetrics,
  selected: boolean,
): paper.Group {
  const sheet = new paper.Group();
  sheet.data.kind = 'sheet';
  sheet.data.courtyardId = c.id;

  // ---- 图框 ----
  const frame = new paper.Path.Rectangle(pt(0, 0), pt(m.width, -m.height));
  frame.fillColor = new paper.Color(PALETTE.sheetFill);
  frame.strokeColor = new paper.Color(selected ? PALETTE.selected : PALETTE.sheetBorder);
  frame.strokeWidth = selected ? STROKE.medium : STROKE.border;
  sheet.addChild(frame);

  // ---- 平面图框 ----
  const pf = m.planFrame;
  const planFramePath = new paper.Path.Rectangle(pt(pf.x, -pf.y), pt(pf.x + pf.w, -(pf.y + pf.h)));
  planFramePath.strokeColor = new paper.Color(PALETTE.sheetBorder);
  planFramePath.strokeWidth = STROKE.thin;
  sheet.addChild(planFramePath);

  const planGroup = new paper.Group();
  planGroup.data.kind = 'plan';
  planGroup.data.courtyardId = c.id;
  sheet.addChild(planGroup);

  const toSheet = m.planToSheet;

  // 院墙（粗线 + 墙厚填充）
  for (const wall of c.walls) {
    const path = paperPath(wall.path.map(toSheet), false);
    path.strokeColor = new paper.Color(PALETTE.wall);
    path.strokeWidth = wall.thickness;
    path.strokeCap = 'square';
    planGroup.addChild(path);
  }

  // 房屋（面填充，可选中编辑）
  for (const house of c.houses) {
    const poly = paperPath(house.polygon.map(toSheet), true);
    poly.fillColor = new paper.Color(PALETTE.houseFill);
    poly.strokeColor = new paper.Color(PALETTE.houseStroke);
    poly.strokeWidth = STROKE.house;
    poly.data.kind = 'house';
    poly.data.courtyardId = c.id;
    poly.data.houseId = house.id;
    planGroup.addChild(poly);
    const b = house.polygon.reduce(
      (acc, p) => ({
        minX: Math.min(acc.minX, p.x),
        minY: Math.min(acc.minY, p.y),
        maxX: Math.max(acc.maxX, p.x),
        maxY: Math.max(acc.maxY, p.y),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    const center = toSheet({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
    planGroup.addChild(makeText(house.name, center, TEXT_SIZE.small, { bold: true }));
  }

  // 踏步
  for (const step of c.steps) {
    planGroup.addChild(makeStepSymbol(step.path.map(toSheet), step.count, step.tread));
  }

  // 出入口（符号随院墙走向旋转，功能 3）
  for (const ent of c.entrances) {
    const seg = doc.road.slopeSegments.find((s) => s.id === ent.slopeId);
    planGroup.addChild(
      makeEntranceSymbol(toSheet(ent.at), ent.wallAngle, ent.width, seg?.grade),
    );
  }

  // 剖切符号
  for (const line of c.sectionLines) {
    planGroup.addChild(makeSectionLine(toSheet(line.from), toSheet(line.to), line.label));
  }

  // 尺寸标注（自动外移在 dimensionLineEnds 内完成，功能 5）
  for (const dim of c.dimensions) {
    const r = dimensionLineEnds(dim, c);
    planGroup.addChild(
      makeDimension(
        toSheet(r.p1),
        toSheet(r.p2),
        toSheet(dim.from),
        toSheet(dim.to),
        dim.text ?? mmText(Math.hypot(dim.to.x - dim.from.x, dim.to.y - dim.from.y)),
      ),
    );
  }

  // ---- 剖面（按统一高程基准对齐，功能 4） ----
  for (const sec of c.sections) {
    const sf = m.sectionFrames.find((f) => f.sectionId === sec.id);
    if (!sf) continue;
    const secGroup = new paper.Group();
    secGroup.data.kind = 'section';
    secGroup.data.courtyardId = c.id;
    secGroup.data.sectionId = sec.id;
    sheet.addChild(secGroup);

    const secFrame = new paper.Path.Rectangle(
      pt(sf.x, -sf.y),
      pt(sf.x + sf.w, -(sf.y + sf.h)),
    );
    secFrame.strokeColor = new paper.Color(PALETTE.sheetBorder);
    secFrame.strokeWidth = STROKE.thin;
    secGroup.addChild(secFrame);
    secGroup.addChild(makeText(`${sec.label} 剖面`, { x: sf.x + sf.w / 2, y: sf.y + sf.h - 700 }, TEXT_SIZE.sheetLabel, { bold: true }));

    const drawLine = (pts: Array<{ d: number; z: number }>, color: string, width: number) => {
      if (pts.length < 2) return;
      const p = paperPath(pts.map((q) => sf.toSheet({ x: q.d, y: q.z })), false);
      p.strokeColor = new paper.Color(color);
      p.strokeWidth = width;
      secGroup.addChild(p);
    };
    drawLine(sec.ground, PALETTE.sectionGround, STROKE.sectionGround);
    drawLine(sec.platform, PALETTE.sectionPlatform, STROKE.medium);
    drawLine(sec.roof, PALETTE.sectionRoof, STROKE.medium);

    // 剖面尺寸
    for (const sd of sec.dimensions) {
      const a = sf.toSheet(sd.from);
      const b = sf.toSheet(sd.to);
      secGroup.addChild(
        makeDimension(a, b, a, b, sd.text ?? mmText(Math.abs(sd.to[sd.type === 'vertical' ? 'y' : 'x'] - sd.from[sd.type === 'vertical' ? 'y' : 'x']))),
      );
    }
  }

  // ---- 平面-剖面引线（布尔挖孔避让，功能 4/5） ----
  const obstacles = [
    ...c.houses.map((h) => h.polygon.map(toSheet)),
    ...c.walls.map((w) => {
      const half = w.thickness / 2;
      const left: Array<{ x: number; y: number }> = [];
      const right: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < w.path.length; i++) {
        const prev = w.path[Math.max(0, i - 1)];
        const next = w.path[Math.min(w.path.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l;
        const ny = dx / l;
        left.push(toSheet({ x: w.path[i].x + nx * half, y: w.path[i].y + ny * half }));
        right.push(toSheet({ x: w.path[i].x - nx * half, y: w.path[i].y - ny * half }));
      }
      return [...left, ...right.reverse()];
    }),
  ];
  for (const link of c.links) {
    const fromSheet = toSheet(link.from);
    const cut = cutLeaderHoles(fromSheet, link.to, obstacles);
    // 同步持久化孔洞（图版局部坐标）
    link.holes = cut.holes;
    link.holesActive = cut.active;
    const leader = makeLeader(cut.visibleSegments);
    leader.data.kind = 'leader';
    leader.data.courtyardId = c.id;
    leader.data.linkId = link.id;
    sheet.addChild(leader);
    sheet.addChild(makeDot(fromSheet, PALETTE.leader));
  }

  // ---- 尺寸表（功能 7 中随文件保存的结构化数据的可视化） ----
  renderTable(c, m, sheet);

  // ---- 标题栏 ----
  const title = makeText(
    `${c.code} 院落测绘图版`,
    { x: m.width / 2, y: 600 },
    TEXT_SIZE.sheetLabel,
    { bold: true },
  );
  sheet.addChild(title);

  return sheet;
}

function renderTable(c: Courtyard, m: SheetMetrics, sheet: paper.Group): void {
  const t = m.tableFrame;
  const rows = c.houses.length + 1;
  const cols = 5;
  const rowH = t.h / (rows + 1);
  const colW = t.w / cols;

  const border = new paper.Path.Rectangle(pt(t.x, -t.y), pt(t.x + t.w, -(t.y + t.h)));
  border.strokeColor = new paper.Color(PALETTE.tableLine);
  border.strokeWidth = STROKE.thin;
  sheet.addChild(border);

  for (let i = 1; i < rows + 1; i++) {
    const y = t.y + i * rowH;
    const l = new paper.Path.Line(pt(t.x, -y), pt(t.x + t.w, -y));
    l.strokeColor = new paper.Color(PALETTE.tableLine);
    l.strokeWidth = STROKE.thin;
    sheet.addChild(l);
  }
  for (let i = 1; i < cols; i++) {
    const x = t.x + i * colW;
    const l = new paper.Path.Line(pt(x, -t.y), pt(x, -(t.y + t.h)));
    l.strokeColor = new paper.Color(PALETTE.tableLine);
    l.strokeWidth = STROKE.thin;
    sheet.addChild(l);
  }

  const headers = ['房屋', '开间(mm)', '进深(mm)', '檐口标高(m)', '台基高差(m)'];
  for (let i = 0; i < cols; i++) {
    sheet.addChild(
      makeText(headers[i], { x: t.x + (i + 0.5) * colW, y: t.y + t.h - rowH * 0.5 }, TEXT_SIZE.table, { bold: true }),
    );
  }
  c.houses.forEach((h, idx) => {
    const sec = c.sections[0];
    const vals = [
      h.name,
      mmText(h.bayWidth),
      mmText(h.depth),
      sec ? (sec.eavesElevation / 1000).toFixed(2) : '—',
      sec ? (sec.platformHeight / 1000).toFixed(2) : '—',
    ];
    const cy = t.y + t.h - rowH * (idx + 1.5);
    vals.forEach((val, i) => {
      sheet.addChild(makeText(val, { x: t.x + (i + 0.5) * colW, y: cy }, TEXT_SIZE.table));
    });
  });
}

/** 图版定位：paper 组的 position/rotation（模型 y 向上 -> paper y 向下） */
export function placeSheet(
  group: paper.Group,
  pos: { x: number; y: number },
  angle: number,
): void {
  group.position = pt(pos.x, -pos.y);
  // 图版局部 y 已在绘制时翻转，这里只需绕 paper 的 z 轴旋转 -angle
  group.rotation = (-angle * 180) / Math.PI;
}

export function fontFamily(): string {
  return FONT;
}
