import type {
  Courtyard,
  ImportBundle,
  RawFeature,
  Section,
  Vec2,
  VillageRoad,
} from '../types.js';
import { uid, v } from '../core/geometry.js';

/**
 * 生成沟谷村落示例数据：沿弯曲村道分布的 4 个院落。
 * 原始要素带测绘常见图层名（院墙/房屋/踏步/出入口/剖切线），用于演示功能 1 的自动识别。
 */

function f(
  layer: string,
  kind: RawFeature['kind'],
  points: Vec2[],
  closed = false,
  label?: string,
): RawFeature {
  return { id: uid('raw'), layer, kind, points, closed, label };
}

/** 矩形院墙路径（局部坐标，毫米） */
function rectWalls(x: number, y: number, w: number, h: number): RawFeature[] {
  return [
    f('院墙-外墙', 'polyline', [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h), v(x, y)]),
  ];
}

function houseRect(x: number, y: number, w: number, h: number, name: string): RawFeature {
  return f(
    '房屋图层',
    'rect',
    [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h)],
    true,
    name,
  );
}

function makeSection(label: string, width: number, eavesZ: number, platformH: number, depth: number): Section {
  const ground = [
    { d: 0, z: 0 },
    { d: width * 0.35, z: 0 },
    { d: width * 0.5, z: platformH },
    { d: width, z: platformH },
  ];
  const platform = [
    { d: width * 0.5, z: platformH },
    { d: width, z: platformH },
  ];
  const roof = [
    { d: width * 0.45, z: platformH },
    { d: width * 0.72, z: eavesZ },
    { d: width * 0.98, z: platformH },
  ];
  return {
    id: uid('sec'),
    label,
    kind: 'cross',
    ground,
    roof,
    platform,
    eavesElevation: eavesZ,
    platformHeight: platformH,
    dimensions: [
      {
        id: uid('sd'),
        type: 'horizontal',
        from: v(width * 0.5, platformH),
        to: v(width * 0.5 + depth, platformH),
        text: String(depth),
        linkedHouseId: undefined,
      },
      {
        id: uid('sd'),
        type: 'vertical',
        from: v(width * 0.5, 0),
        to: v(width * 0.5, platformH),
        text: String(platformH),
      },
    ],
  };
}

interface YardSpec {
  code: string;
  order: number;
  w: number;
  h: number;
  bay: number;
  depth: number;
  eaves: number;
  platform: number;
  /** 踏步离墙很近的窄院（演示尺寸自动外移） */
  narrow?: boolean;
}

const SPECS: YardSpec[] = [
  { code: 'Y01', order: 0, w: 14000, h: 11000, bay: 9000, depth: 4200, eaves: 3600, platform: 450 },
  { code: 'Y02', order: 1, w: 12000, h: 7000, bay: 8400, depth: 3300, eaves: 3300, platform: 600, narrow: true },
  { code: 'Y03', order: 2, w: 16000, h: 12000, bay: 10800, depth: 4800, eaves: 3900, platform: 300 },
  { code: 'Y04', order: 3, w: 13000, h: 9000, bay: 9600, depth: 3900, eaves: 3450, platform: 750, narrow: true },
];

function buildYard(spec: YardSpec): { features: RawFeature[]; sections: Section[] } {
  const { w, h } = spec;
  const features: RawFeature[] = [];
  features.push(...rectWalls(0, 0, w, h));

  // 正房靠北墙（y 大的一侧）
  const hx = (w - spec.bay) / 2;
  const hy = h - spec.depth - 600;
  const house = houseRect(hx, hy, spec.bay, spec.depth, `${spec.code}正房`);
  features.push(house);

  // 厢房（Y03 二院落带厢房）
  if (spec.code === 'Y03') {
    features.push(houseRect(900, 2400, 3600, 4200, 'Y03东厢房'));
  }

  // 踏步：正房门口；窄院时踏步紧贴院墙
  const stepX = hx + spec.bay / 2;
  const stepY = hy - (spec.narrow ? 350 : 1400);
  features.push(
    f('踏步石阶', 'polyline', [v(stepX - 1500, stepY), v(stepX + 1500, stepY)]),
  );

  // 出入口：南墙中点（y=0 的墙），院墙沿 x 走向 -> wallAngle=0
  features.push(f('院落出入口', 'point', [v(w / 2, 0)]));

  // 剖切线：横向切过正房
  const sec = makeSection('1-1', w, spec.eaves, spec.platform, spec.depth);
  features.push(
    f('剖切线', 'polyline', [v(w / 2, 400), v(w / 2, h - 400)]),
  );

  // 把房屋 id 关联到剖面尺寸需要在导入后做，这里先返回
  return { features, sections: [sec] };
}

export function buildSampleBundle(): ImportBundle {
  const road: VillageRoad = {
    // 沿沟谷弯曲的村道（全局毫米坐标）
    centerline: [
      v(0, 0),
      v(22000, 1500),
      v(46000, -1200),
      v(72000, 2600),
      v(100000, 800),
      v(128000, -1800),
    ],
    slopeSegments: [
      { id: uid('slope'), t0: 0.08, t1: 0.28, grade: 4.2, rise: 0 },
      { id: uid('slope'), t0: 0.55, t1: 0.78, grade: -2.6, rise: 0 },
    ],
  };

  const courtyards = SPECS.map((spec) => {
    const built = buildYard(spec);
    return {
      code: spec.code,
      order: spec.order,
      features: built.features,
      sections: built.sections,
    };
  });

  return {
    projectName: '沟谷村落院落测绘（示例工程）',
    road,
    courtyards,
  };
}

/** 导入后补关联：剖面水平尺寸关联正房，使进深编辑联动剖面（功能 8） */
export function linkSectionsToHouses(courtyards: Courtyard[]): void {
  for (const c of courtyards) {
    const main = c.houses[0];
    const sec = c.sections[0];
    if (!main || !sec) continue;
    for (const sd of sec.dimensions) {
      if (sd.type === 'horizontal') sd.linkedHouseId = main.id;
    }
  }
}
