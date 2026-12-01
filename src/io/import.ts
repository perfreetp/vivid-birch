import type {
  Courtyard,
  DimensionRecord,
  Entrance,
  ImportBundle,
  RawFeature,
  RecognitionEntry,
  Section,
  SectionLine,
  SurveyDocument,
  Vec2,
  WallSegment,
  HouseFootprint,
  StepFeature,
  PlanSectionLink,
} from '../types.js';
import { groupFeatures } from '../layer/recognize.js';
import {
  angleOf,
  closestOnPolyline,
  polygonBounds,
  sub,
  uid,
  v,
} from '../core/geometry.js';

const DEFAULT_WALL_THICKNESS = 240;
const DEFAULT_STEP_COUNT = 5;
const DEFAULT_STEP_TREAD = 300;
const DEFAULT_ENTRANCE_WIDTH = 1200;

function featurePath(f: RawFeature): Vec2[] {
  return f.points.map((p) => v(p.x, p.y));
}

/** 在院墙上找出与给定点最近的墙体走向角 */
function nearestWallAngle(walls: WallSegment[], p: Vec2): number {
  let best = 0;
  let bestD = Infinity;
  for (const w of walls) {
    const r = closestOnPolyline(p, w.path);
    if (r.d < bestD) {
      bestD = r.d;
      const i = Math.min(r.segIndex, w.path.length - 2);
      best = angleOf(sub(w.path[i + 1], w.path[i]));
    }
  }
  return best;
}

/** 由房屋多边形推导开间/进深：长边为开间，短边为进深 */
function houseFromFeature(f: RawFeature, idx: number): HouseFootprint {
  const poly = featurePath(f);
  const b = polygonBounds(poly);
  return {
    id: uid('house'),
    polygon: poly,
    name: f.label || `房屋${idx + 1}`,
    bayWidth: Math.round(b.w),
    depth: Math.round(b.h),
  };
}

/** 为房屋自动生成开间、进深两道尺寸 */
function houseDimensions(house: HouseFootprint): DimensionRecord[] {
  const b = polygonBounds(house.polygon);
  return [
    {
      id: uid('dim'),
      from: v(b.min.x, b.min.y),
      to: v(b.max.x, b.min.y),
      orientation: 'horizontal',
      offset: 350,
      text: String(house.bayWidth),
      linkedHouseId: house.id,
      linkedAxis: 'bay',
    },
    {
      id: uid('dim'),
      from: v(b.min.x, b.min.y),
      to: v(b.min.x, b.max.y),
      orientation: 'vertical',
      offset: 350,
      text: String(house.depth),
      linkedHouseId: house.id,
      linkedAxis: 'depth',
    },
  ];
}

/** 院落总尺寸（外包矩形宽/高） */
function overallDimensions(points: Vec2[]): DimensionRecord[] {
  if (points.length < 2) return [];
  const b = polygonBounds(points);
  return [
    {
      id: uid('dim'),
      from: v(b.min.x, b.min.y),
      to: v(b.max.x, b.min.y),
      orientation: 'horizontal',
      offset: 900,
      text: String(Math.round(b.w)),
    },
    {
      id: uid('dim'),
      from: v(b.min.x, b.min.y),
      to: v(b.min.x, b.max.y),
      orientation: 'vertical',
      offset: 900,
      text: String(Math.round(b.h)),
    },
  ];
}

function extractEntrances(features: RawFeature[], walls: WallSegment[]): Entrance[] {
  const out: Entrance[] = [];
  for (const f of features) {
    const p = f.points[0];
    if (!p) continue;
    const at = v(p.x, p.y);
    out.push({
      id: uid('ent'),
      at,
      wallAngle: nearestWallAngle(walls, at),
      width: DEFAULT_ENTRANCE_WIDTH,
    });
  }
  return out;
}

function extractSectionLines(features: RawFeature[], sections: Section[]): SectionLine[] {
  const out: SectionLine[] = [];
  let auto = 0;
  for (const f of features) {
    if (f.points.length < 2) continue;
    const section = sections[auto];
    auto += 1;
    out.push({
      id: uid('sline'),
      kind: /纵/.test(f.layer) ? 'longitudinal' : 'cross',
      from: v(f.points[0].x, f.points[0].y),
      to: v(f.points[1].x, f.points[1].y),
      label: f.label || `${auto}-${auto}`,
      sectionId: section?.id ?? '',
    });
  }
  return out;
}

function buildLinks(lines: SectionLine[]): PlanSectionLink[] {
  return lines.map((line) => ({
    id: uid('link'),
    sectionLineId: line.id,
    from: {
      x: (line.from.x + line.to.x) / 2,
      y: (line.from.y + line.to.y) / 2,
    },
    to: { x: 0, y: 0 },
    holes: [],
    holesActive: false,
  }));
}

/** 导入一个院落分组 */
function buildCourtyard(
  code: string,
  order: number | undefined,
  features: RawFeature[],
  sections: Section[],
  log: RecognitionEntry[],
): Courtyard {
  const grouped = groupFeatures(features);
  const cid = uid('cy');

  const walls: WallSegment[] = grouped.walls.map((f) => ({
    id: uid('wall'),
    path: featurePath(f),
    thickness: DEFAULT_WALL_THICKNESS,
  }));
  const houses: HouseFootprint[] = grouped.houses.map((f, i) => houseFromFeature(f, i));
  const steps: StepFeature[] = grouped.steps.map((f) => ({
    id: uid('step'),
    path: featurePath(f),
    count: DEFAULT_STEP_COUNT,
    tread: DEFAULT_STEP_TREAD,
  }));

  const entrances = extractEntrances(grouped.entrances, walls);
  const sectionLines = extractSectionLines(grouped.sections, sections);

  const dimensions: DimensionRecord[] = [];
  for (const h of houses) dimensions.push(...houseDimensions(h));
  const allPoints = features.flatMap((f) => f.points);
  dimensions.push(...overallDimensions(allPoints));

  // 识别日志（按原始图层汇总，映射到完整要素分类）
  const layerSeen = new Map<string, number>();
  for (const f of features) layerSeen.set(f.layer, (layerSeen.get(f.layer) ?? 0) + 1);
  const classify = (layerName: string): RecognitionEntry['mappedTo'] => {
    if (grouped.walls.some((f) => f.layer === layerName)) return 'wall';
    if (grouped.houses.some((f) => f.layer === layerName)) return 'house';
    if (grouped.steps.some((f) => f.layer === layerName)) return 'step';
    if (grouped.entrances.some((f) => f.layer === layerName)) return 'entrance';
    if (grouped.sections.some((f) => f.layer === layerName)) return 'section';
    return 'unknown';
  };
  for (const [layerName, count] of layerSeen) {
    log.push({ courtyardId: cid, rawLayer: layerName, mappedTo: classify(layerName), featureCount: count });
  }

  return {
    id: cid,
    code,
    order,
    walls,
    houses,
    steps,
    entrances,
    sectionLines,
    dimensions,
    sections,
    links: buildLinks(sectionLines),
    sheetPos: v(0, 0),
    sheetAngle: 0,
    manual: false,
  };
}

/** 缺省村道：沿 x 方向展开的折线，保证无道路数据时也能成带 */
function defaultRoad(): SurveyDocument['road'] {
  return {
    centerline: [v(0, 0), v(50000, 0), v(100000, 0)],
    slopeSegments: [],
  };
}

/** 导入入口：接受 ImportBundle，产出可编辑的 SurveyDocument */
export function importBundle(bundle: ImportBundle): SurveyDocument {
  const log: RecognitionEntry[] = [];
  const courtyards = bundle.courtyards.map((c) =>
    buildCourtyard(c.code, c.order, c.features, c.sections ?? [], log),
  );
  return {
    schemaVersion: 1,
    projectName: bundle.projectName ?? '未命名测绘项目',
    road: bundle.road ?? defaultRoad(),
    courtyards,
    recognitionLog: log,
  };
}

/** 重新打开完整成果文件（功能 7）：通过结构校验后直接恢复，保持全部编辑关系 */
export function reopenDocument(json: unknown): SurveyDocument {
  const doc = json as SurveyDocument;
  if (!doc || doc.schemaVersion !== 1 || !Array.isArray(doc.courtyards) || !doc.road) {
    throw new Error('文件不是有效的测绘成果文档（schemaVersion=1 校验失败）');
  }
  for (const c of doc.courtyards) {
    // 兜底：旧版本可能缺少后加字段
    c.links ??= [];
    c.manual ??= false;
    for (const link of c.links) {
      link.holes ??= [];
      link.holesActive ??= false;
    }
    for (const h of c.houses) {
      h.bayWidth = Math.round(h.bayWidth);
      h.depth = Math.round(h.depth);
    }
  }
  doc.road.slopeSegments ??= [];
  doc.recognitionLog ??= [];
  return doc;
}
