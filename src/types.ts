/**
 * 领域模型与持久化类型定义。
 *
 * 坐标约定：
 * - 平面图元（院墙/房屋/踏步/出入口/剖面线/尺寸界线）使用院落局部测绘坐标，单位毫米，x 东向、y 北向。
 * - 村道中心线节点为沿沟谷的全局走向坐标，单位毫米，仅用于决定图版排列次序与旋转角。
 * - 剖面数据中的标高（eaves/base）为绝对高程，单位毫米，用于跨院落统一基准对齐。
 */

export type LayerKind = 'wall' | 'house' | 'step';

export interface Vec2 {
  x: number;
  y: number;
}

/** 带分类的原始图层要素，导入后归并到三个语义图层 */
export interface RawFeature {
  id: string;
  /** 原始图层名，识别依据见 layer/recognize.ts */
  layer: string;
  kind: 'polyline' | 'polygon' | 'rect' | 'point';
  points: Vec2[];
  /** 闭合面（多边形/矩形）为 true */
  closed?: boolean;
  label?: string;
}

export interface WallSegment {
  id: string;
  /** 墙体走向折线（局部坐标，毫米） */
  path: Vec2[];
  /** 墙厚，毫米 */
  thickness: number;
}

export interface HouseFootprint {
  id: string;
  /** 房屋外墙角点，闭合矩形/多边形，局部坐标（毫米） */
  polygon: Vec2[];
  /** 房间/房屋名称 */
  name: string;
  /** 开间：房屋沿街墙方向的面宽（毫米） */
  bayWidth: number;
  /** 进深：垂直于街墙方向的尺寸（毫米） */
  depth: number;
}

export interface StepFeature {
  id: string;
  /** 踏步走向线（局部坐标，毫米） */
  path: Vec2[];
  /** 踏步数量 */
  count: number;
  /** 每级踏面宽度（毫米） */
  tread: number;
}

export interface Entrance {
  id: string;
  /** 出入口中点，局部坐标（毫米） */
  at: Vec2;
  /** 院墙走向角（弧度，局部坐标系），出入口符号按此旋转 */
  wallAngle: number;
  /** 入口宽度（毫米） */
  width: number;
  /** 关联的村道纵坡分段 id，用于把坡度值标在出入口旁 */
  slopeId?: string;
}

export type SectionLineKind = 'cross' | 'longitudinal';

export interface SectionLine {
  id: string;
  kind: SectionLineKind;
  /** 剖切位置线（局部坐标，毫米） */
  from: Vec2;
  to: Vec2;
  /** 剖切编号，如 1-1 */
  label: string;
  /** 关联剖面 id */
  sectionId: string;
}

export interface SectionPoint {
  /** 距剖切起点的水平距离（毫米） */
  d: number;
  /** 绝对高程（毫米） */
  z: number;
}

export interface SectionDimension {
  id: string;
  /** 尺寸文字，如 "3600"、"+0.45"；为空时由 from/to 自动生成 */
  text?: string;
  /** 剖面空间内的水平/竖直起止点（毫米） */
  from: Vec2;
  to: Vec2;
  /** 尺寸类型：水平距离 / 高差 / 标高 */
  type: 'horizontal' | 'vertical' | 'elevation';
  /** 关联房屋 id，房屋进深变化时同步更新（type=horizontal 时生效） */
  linkedHouseId?: string;
}

export interface Section {
  id: string;
  label: string;
  kind: SectionLineKind;
  /** 室外地坪/台基线 */
  ground: SectionPoint[];
  /** 屋面/檐口线 */
  roof: SectionPoint[];
  /** 台基顶面线 */
  platform: SectionPoint[];
  /** 檐口标高（毫米，绝对高程） */
  eavesElevation: number;
  /** 台基高差（毫米，相对室外地坪） */
  platformHeight: number;
  dimensions: SectionDimension[];
}

export type DimensionOrientation = 'horizontal' | 'vertical';

export interface DimensionRecord {
  id: string;
  /** 被标注的两个界线点（局部坐标，毫米） */
  from: Vec2;
  to: Vec2;
  orientation: DimensionOrientation;
  /** 尺寸线偏移量：沿标注法线方向距被注线段的距离（毫米，自动外移后更新） */
  offset: number;
  text?: string;
  /** 关联房屋，开间/进深编辑时随动 */
  linkedHouseId?: string;
  /** 关联的是开间(bay)还是进深(depth) */
  linkedAxis?: 'bay' | 'depth';
}

/** 平面图与剖面之间的关联引线（同时承担孔洞避让关系的持久化） */
export interface PlanSectionLink {
  id: string;
  sectionLineId: string;
  /** 引线起点（平面上的剖切符号处，局部坐标） */
  from: Vec2;
  /** 引线终点（剖面图框边缘点，图版局部坐标，毫米） */
  to: Vec2;
  /**
   * 布尔挖孔记录：引线穿过图元时，被图元填充分割出的空白段（局部坐标区间）。
   * 重新打开文件后据此重建镂空，保持可继续编辑。
   */
  holes: Array<{ from: Vec2; to: Vec2 }>;
  /** 挖孔是否在最近一次重算中实际命中图元 */
  holesActive: boolean;
}

export interface SlopeSegment {
  id: string;
  /** 村道中心线上的起止参数（0~1，按投影长度比例） */
  t0: number;
  t1: number;
  /** 纵坡，百分比，正值上坡 */
  grade: number;
  /** 起终点高差（毫米），由 grade 与段长推导，仅作记录 */
  rise: number;
}

export interface VillageRoad {
  /** 村道中心线（沟谷全局坐标，毫米） */
  centerline: Vec2[];
  slopeSegments: SlopeSegment[];
}

export interface Courtyard {
  id: string;
  /** 院落编号，如 Y03 */
  code: string;
  /** 沿村道的排列序号（缺省时按出入口在中心线上的投影排序） */
  order?: number;
  walls: WallSegment[];
  houses: HouseFootprint[];
  steps: StepFeature[];
  entrances: Entrance[];
  sectionLines: SectionLine[];
  dimensions: DimensionRecord[];
  sections: Section[];
  links: PlanSectionLink[];
  /** 图版在带状布局中的基准位置（模型空间，毫米），拖动后持久化 */
  sheetPos: Vec2;
  /** 图版旋转角（弧度），由村道切线推导，手动拖动平移不改变角度 */
  sheetAngle: number;
  /** 手动拖动过的图版不再参与自动让位的强制位移，只参与碰撞松弛 */
  manual: boolean;
}

export interface SurveyDocument {
  schemaVersion: 1;
  projectName: string;
  road: VillageRoad;
  courtyards: Courtyard[];
  /** 导入识别日志，供界面展示识别结果 */
  recognitionLog: RecognitionEntry[];
}

export interface RecognitionEntry {
  courtyardId: string;
  rawLayer: string;
  mappedTo: 'wall' | 'house' | 'step' | 'entrance' | 'section' | 'unknown';
  featureCount: number;
}

/** 导入包：按院落编号分组的原始测绘数据 */
export interface ImportBundle {
  projectName?: string;
  road?: VillageRoad;
  courtyards: Array<{
    code: string;
    order?: number;
    features: RawFeature[];
    sections?: Section[];
  }>;
}
