// 全局领域类型定义 —— 生态廊道规划数据模型

/** 世界坐标范围（单位：km，y 轴向北） */
export const WORLD_W = 120
export const WORLD_H = 90

/** 生境类型 */
export type HabitatKey =
  | 'forest_evergreen' // 常绿阔叶林
  | 'forest_mixed' // 针阔混交林
  | 'shrub' // 灌丛
  | 'grass' // 草地
  | 'wetland' // 湿地草甸
  | 'water' // 河流水面
  | 'farmland' // 耕地
  | 'built' // 建设用地

export interface HabitatDef {
  key: HabitatKey
  name: string
  color: string // 斑块填充色
  cost: number // 默认阻力赋值 0-100
  group: 'core' | 'semi' | 'matrix' | 'barrier'
}

export interface ProtectedArea {
  id: string // 保护地编号 BH-001
  name: string
  level: string // 国家级 / 省级 / 市级
  type: string // 自然保护区 / 湿地公园 / 森林公园 / 保护红线
  ring: [number, number][] // 边界环（世界坐标 km）
  label: [number, number] // 标注锚点
  areaKm2: number
}

export interface Patch {
  id: string // PB-xxxxx / SP-01
  name: string
  kind: 'source' | 'general'
  habitat: HabitatKey
  ring: [number, number][] // 多边形环（世界坐标）
  cx: number
  cy: number
  areaKm2: number
  paId?: string // 所属保护地编号
  resistance: number // 中心阻力值（版本A基准）
  species?: number // 记录物种数（源斑块）
  notable?: boolean // 有名的重点一般斑块
}

export interface Road {
  id: string
  name: string
  cls: 'highway_new' | 'provincial' | 'county' | 'forest' | 'planned'
  state: 'built' | 'planned'
  ring: [number, number][] // 中心线
  widthPx: number // 视觉宽度基准
  barrierAdd: number // 阻力增量
  bufferKm: number // 干扰缓冲半径
  labelAt: number // 标签所在路径点序号比例
}

export interface River {
  id: string
  name: string
  ring: [number, number][]
  width: number
}

export interface SpeciesPoint {
  id: string
  species: string
  latin: string
  group: 'bird' | 'mammal' | 'amphibian' | 'plant'
  x: number
  y: number
  paId?: string
}

export interface Corridor {
  id: string
  name: string
  fromId: string // 源斑块 id
  toId: string
  fromName: string
  toName: string
  path: [number, number][] // 平滑后的廊道中心线
  lengthKm: number
  widthKm: number
  key?: boolean // 重点廊道（青岚廊道）
  status: 'planned' | 'cut'
}

export interface PinchPoint {
  id: string
  name: string
  x: number
  y: number
  corridorId: string
  kind: 'road_cut' | 'crossing' | 'narrow'
  roadId?: string
  severity: 'high' | 'mid' | 'low'
  cut?: boolean // 是否被新建道路切断
  note: string
}

export interface SteppingStone {
  id: string
  name: string
  x: number
  y: number
  areaKm2: number
  note: string
}

/** 一版阻力赋值方案 */
export interface ResistanceVersion {
  key: 'A' | 'B'
  label: string
  desc: string
  habitatCost: Record<HabitatKey, number>
  /** 粗网格连续阻力场（GW x GH），行优先 */
  grid: Float32Array
  gw: number
  gh: number
}

/** 七级色带 */
export const CLASS_COLORS = [
  '#1a9850', // 1 低阻力（畅达）
  '#66bd63',
  '#a6d96a',
  '#ffffbf', // 4 中
  '#fdae61',
  '#f46d43',
  '#d73027' // 7 高阻力（阻隔）
]
export const CLASS_NAMES = [
  '极低阻力',
  '低阻力',
  '较低阻力',
  '中等阻力',
  '较高阻力',
  '高阻力',
  '极高阻力'
]
/** 6 个阈值把 0-100 切成 7 级 */
export const DEFAULT_THRESHOLDS = [14, 28, 42, 56, 70, 84]

export interface SceneData {
  regionName: string
  protectedAreas: ProtectedArea[]
  patches: Patch[]
  sourcePatches: Patch[]
  roads: Road[]
  rivers: River[]
  species: SpeciesPoint[]
  corridors: Corridor[]
  pinches: PinchPoint[]
  stones: SteppingStone[]
  versions: Record<'A' | 'B', ResistanceVersion>
  habitatDefs: HabitatDef[]
  stats: {
    patchTotal: number
    sourceTotal: number
    generalTotal: number
    paTotal: number
    corridorTotal: number
    pinchTotal: number
    stoneTotal: number
    speciesTotal: number
    areaKm2: number
  }
  /** 生境类型采样函数（参数重算阻力面时复用，不参与序列化） */
  habitatAt: (x: number, y: number) => HabitatKey
  /** 按方案版本返回生境采样器（A 版不含新建 G321 的建成干扰） */
  habitatAtVersion: (version: 'A' | 'B') => (x: number, y: number) => HabitatKey
}

export interface FocusRequest {
  id: string | null
  nonce: number
  k?: number
  x?: number
  y?: number
}

export interface ClusterItem {
  kind: 'patch-label' | 'species'
  id: string
  x: number
  y: number
  title: string
  sub?: string
}

export interface Cluster {
  x: number
  y: number
  items: ClusterItem[]
  radius: number
}
