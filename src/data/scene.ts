// 场景数据构建：确定性生成「青岚流域生态廊道规划区」全套演示数据
// 对应规划师导入的四类数据：保护地边界 / 遥感生境类型 / 物种点位 / 阻力赋值参数
import {
  WORLD_W, WORLD_H, HabitatDef, HabitatKey, ProtectedArea, Patch, Road, River,
  SpeciesPoint, Corridor, PinchPoint, SteppingStone, ResistanceVersion, SceneData,
  DEFAULT_THRESHOLDS
} from '../types'
import {
  mulberry32, ValueNoise, Pt, ringArea, ringCentroid, smoothPath, pathLength,
  distToPolyline, pointInRing, polylineIntersections, clamp
} from './util'

export const HABITAT_DEFS: HabitatDef[] = [
  { key: 'forest_evergreen', name: '常绿阔叶林', color: '#2e7d4f', cost: 6, group: 'core' },
  { key: 'forest_mixed', name: '针阔混交林', color: '#4f9d63', cost: 12, group: 'core' },
  { key: 'wetland', name: '湿地草甸', color: '#3fa7a0', cost: 16, group: 'core' },
  { key: 'shrub', name: '灌丛', color: '#8fbf6a', cost: 26, group: 'semi' },
  { key: 'grass', name: '草地', color: '#cdd97a', cost: 38, group: 'semi' },
  { key: 'farmland', name: '耕地', color: '#d9b36c', cost: 52, group: 'matrix' },
  { key: 'water', name: '河流水面', color: '#3b82c4', cost: 62, group: 'barrier' },
  { key: 'built', name: '建设用地', color: '#9aa0a6', cost: 88, group: 'barrier' }
]
export const HABITAT_MAP: Record<HabitatKey, HabitatDef> = Object.fromEntries(
  HABITAT_DEFS.map((d) => [d.key, d])
) as Record<HabitatKey, HabitatDef>

/** 两版阻力赋值参数（B 版对部分地类重新标定，并叠加新建道路干扰） */
export const COST_A: Record<HabitatKey, number> = {
  forest_evergreen: 6, forest_mixed: 12, wetland: 16, shrub: 26,
  grass: 38, farmland: 52, water: 62, built: 88
}
export const COST_B: Record<HabitatKey, number> = {
  forest_evergreen: 5, forest_mixed: 10, wetland: 14, shrub: 24,
  grass: 41, farmland: 58, water: 70, built: 93
}

const GW = 320
const GH = 240

const frame = () => new Promise((r) => setTimeout(r, 0))

/** 不规则多边形环（围绕中心的径向扰动 blob） */
function blobRing(cx: number, cy: number, rx: number, ry: number, n: number, rnd: () => number, rough = 0.22): Pt[] {
  const ring: Pt[] = []
  const phase = rnd() * Math.PI * 2
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const r = 1 + (rnd() - 0.5) * 2 * rough + Math.sin(a * 3 + phase) * 0.08
    ring.push([
      clamp(cx + Math.cos(a) * rx * r, 0.5, WORLD_W - 0.5),
      clamp(cy + Math.sin(a) * ry * r, 0.5, WORLD_H - 0.5)
    ])
  }
  return ring
}

// ---------------------------------------------------------------- 保护地边界
function buildProtectedAreas(): ProtectedArea[] {
  const rnd = mulberry32(4469501)
  const specs: Array<[string, string, string, string, number, number, number, number, number]> = [
    // id, 名称, 级别, 类型, cx, cy, rx, ry, 点数
    ['BH-2011-001', '云岭山省级自然保护区', '省级', '森林生态系统自然保护区', 26, 66, 17, 12.5, 30],
    ['BH-2014-007', '清溪河湿地保护小区', '市级', '湿地保护小区', 53, 30, 21, 9.5, 28],
    ['BH-2018-013', '石鼓岭森林公园', '国家级', '森林公园', 92, 62, 12.5, 10.5, 26],
    ['BH-2021-022', '北塬生态保护红线区', '省级', '生态保护红线', 17, 31, 9.5, 14, 26],
    ['BH-2019-031', '白鹭洲湿地公园', '省级', '湿地公园', 96, 23, 12, 8, 24]
  ]
  return specs.map(([id, name, level, type, cx, cy, rx, ry, n], i) => {
    const ring = blobRing(cx, cy, rx, ry, n, mulberry32(4469510 + i * 99), 0.18)
    const c = ringCentroid(ring)
    return { id, name, level, type, ring, label: c, areaKm2: ringArea(ring) }
  })
}

// ---------------------------------------------------------------- 河流与道路
function buildRivers(): River[] {
  return [
    {
      id: 'RV-01', name: '青溪', width: 0.55,
      ring: smoothPath([
        [8, 72], [16, 66], [26, 60], [34, 52], [42, 46], [48, 38],
        [52, 32], [58, 28], [66, 25], [76, 21], [88, 18], [100, 15], [114, 12]
      ], 6)
    },
    {
      id: 'RV-02', name: '西河支流', width: 0.3,
      ring: smoothPath([[6, 84], [10, 76], [12, 70], [10, 62], [14, 54], [18, 46]], 6)
    },
    {
      id: 'RV-03', name: '柳湾河', width: 0.32,
      ring: smoothPath([[70, 8], [74, 14], [78, 18], [84, 20], [92, 20]], 6)
    }
  ]
}

function buildRoads(): Road[] {
  const mk = (r: Road): Road => ({ ...r, ring: smoothPath(r.ring as Pt[], 5) })
  return [
    mk({
      id: 'RD-G321', name: 'G321 青岚新建省道（在建）', cls: 'highway_new', state: 'built',
      ring: [[4, 47.2], [16, 46.2], [30, 45.4], [44.6, 45.0], [58, 44.7], [72, 45.5], [86, 46.4], [100, 45.8], [116, 44.9]],
      widthPx: 7, barrierAdd: 56, bufferKm: 0.95, labelAt: 0.5
    }),
    mk({
      id: 'RD-X203', name: 'X203 云岭县道', cls: 'county', state: 'built',
      ring: [[13, 89], [15, 78], [16, 66], [17, 54], [18, 42], [18, 30], [16, 18], [14, 6]],
      widthPx: 4, barrierAdd: 16, bufferKm: 0.5, labelAt: 0.32
    }),
    mk({
      id: 'RD-X211', name: 'X211 石鼓岭县道', cls: 'county', state: 'built',
      ring: [[66, 89], [72, 80], [78, 72], [84, 66], [90, 62], [96, 54], [102, 44], [106, 32], [108, 18], [110, 6]],
      widthPx: 4, barrierAdd: 15, bufferKm: 0.5, labelAt: 0.55
    }),
    mk({
      id: 'RD-G108', name: 'G108 南环国道', cls: 'provincial', state: 'built',
      ring: [[2, 10], [18, 11], [34, 9.5], [52, 10.5], [70, 9], [88, 10.5], [106, 9], [118, 10]],
      widthPx: 5.5, barrierAdd: 24, bufferKm: 0.7, labelAt: 0.5
    }),
    mk({
      id: 'RD-Y012', name: 'Y012 云岭林区道路', cls: 'forest', state: 'built',
      ring: [[18, 68], [24, 64], [30, 61], [36, 59], [42, 57]],
      widthPx: 2.6, barrierAdd: 7, bufferKm: 0.3, labelAt: 0.5
    }),
    mk({
      id: 'RD-Y017', name: 'Y017 清溪湿地巡护道', cls: 'forest', state: 'built',
      ring: [[40, 33], [48, 31], [56, 29.5], [64, 28.5], [72, 27]],
      widthPx: 2.6, barrierAdd: 6, bufferKm: 0.3, labelAt: 0.5
    }),
    mk({
      id: 'RD-Y021', name: 'Y021 白鹭洲圩堤路', cls: 'forest', state: 'built',
      ring: [[88, 26], [94, 24], [100, 23], [106, 22]],
      widthPx: 2.4, barrierAdd: 6, bufferKm: 0.3, labelAt: 0.5
    })
  ]
}

// ---------------------------------------------------------------- 生境类型场
function makeHabitatSampler(pas: ProtectedArea[], rivers: River[], roads: Road[], opts: { ignoreRoadIds?: Set<string> } = {}) {
  const noise = new ValueNoise(4469577)
  const noise2 = new ValueNoise(99173)
  const ignore = opts.ignoreRoadIds ?? new Set<string>()
  return function habitatAt(x: number, y: number): HabitatKey {
    // 河流水面 / 湿地缓冲
    let dRiver = Infinity
    for (const r of rivers) dRiver = Math.min(dRiver, distToPolyline([x, y], r.ring))
    if (dRiver < 0.22) return 'water'
    if (dRiver < 0.95) return 'wetland'
    // 道路周边建设用地 / 耕地（被忽略的道路视为尚未建设的规划线位）
    let dRoad = Infinity
    for (const rd of roads) {
      if (ignore.has(rd.id)) continue
      dRoad = Math.min(dRoad, distToPolyline([x, y], rd.ring))
    }
    if (dRoad < 0.35) return 'built'
    if (dRoad < 1.1) return 'farmland'
    // 保护地内部：以森林为主
    let inPA: ProtectedArea | null = null
    for (const pa of pas) if (pointInRing([x, y], pa.ring)) { inPA = pa; break }
    const n = noise.fbm(x / 14, y / 14, 4)
    const n2 = noise2.fbm(x / 6 + 30, y / 6, 3)
    if (inPA) {
      if (inPA.id === 'BH-2014-007' || inPA.id === 'BH-2019-031') {
        return n > 0.42 ? 'wetland' : n > 0.2 ? 'forest_mixed' : 'grass'
      }
      if (n > 0.52) return 'forest_evergreen'
      if (n > 0.3) return 'forest_mixed'
      if (n > 0.16) return 'shrub'
      return 'grass'
    }
    // 山区（北/西/东高海拔意象）
    const mountain = clamp((y - 48) / 26, 0, 1) * 0.6 + clamp((x - 78) / 40, 0, 1) * 0.35 + clamp((30 - x) / 30, 0, 1) * 0.3
    if (mountain > 0.35 && n > 0.42) return n2 > 0.5 ? 'forest_evergreen' : 'forest_mixed'
    if (mountain > 0.2 && n > 0.3) return 'shrub'
    // 平原基质：耕地 + 草地 + 灌丛镶嵌
    if (n2 > 0.62) return 'farmland'
    if (n > 0.55) return 'grass'
    if (n > 0.4) return 'shrub'
    return 'farmland'
  }
}

/** 计算一版阻力连续网格（行优先，GW*GH） */
export function computeResistanceGrid(
  cost: Record<HabitatKey, number>,
  habitatAt: (x: number, y: number) => HabitatKey,
  roads: Road[],
  versionKey: 'A' | 'B'
): Float32Array {
  const grid = new Float32Array(GW * GH)
  const cw = WORLD_W / GW
  const ch = WORLD_H / GH
  const noise = new ValueNoise(versionKey === 'A' ? 1234 : 5678)
  for (let iy = 0; iy < GH; iy++) {
    for (let ix = 0; ix < GW; ix++) {
      const x = (ix + 0.5) * cw
      const y = (iy + 0.5) * ch
      const h = habitatAt(x, y)
      let v = cost[h]
      // 微地形 / 解译噪声
      v += (noise.fbm(x / 9, y / 9, 3) - 0.5) * 7
      // 道路干扰衰减叠加
      for (const rd of roads) {
        let add = rd.barrierAdd
        if (rd.id === 'RD-G321' && versionKey === 'A') add = 0 // 干扰前：新省道尚为规划线位，无阻力效应
        if (add <= 0) continue
        const d = distToPolyline([x, y], rd.ring)
        v += add * Math.exp(-d / rd.bufferKm)
      }
      grid[iy * GW + ix] = clamp(v, 2, 99)
    }
  }
  return grid
}

/** 按阈值把阻力值分级为 0..6 */
export function classOf(v: number, thresholds: number[]): number {
  for (let i = 0; i < thresholds.length; i++) if (v < thresholds[i]) return i
  return 6
}

// ---------------------------------------------------------------- 源斑块（26 个）
interface SourceSpec { id: string; name: string; x: number; y: number; rx: number; ry: number; habitat: HabitatKey; paId?: string; species: number }
const SOURCE_SPECS: SourceSpec[] = [
  { id: 'SP-01', name: '云岭山主峰源斑块', x: 27, y: 68, rx: 5.2, ry: 4.2, habitat: 'forest_evergreen', paId: 'BH-2011-001', species: 96 },
  { id: 'SP-02', name: '云岭山西坡源斑块', x: 18, y: 60, rx: 4.0, ry: 3.2, habitat: 'forest_mixed', paId: 'BH-2011-001', species: 71 },
  { id: 'SP-03', name: '云岭山南麓源斑块', x: 38, y: 52, rx: 4.4, ry: 3.4, habitat: 'forest_evergreen', paId: 'BH-2011-001', species: 88 },
  { id: 'SP-04', name: '石鼓岭核心源斑块', x: 92, y: 64, rx: 4.6, ry: 3.8, habitat: 'forest_evergreen', paId: 'BH-2018-013', species: 83 },
  { id: 'SP-05', name: '石鼓岭南麓源斑块', x: 86, y: 55, rx: 3.6, ry: 3.0, habitat: 'forest_mixed', paId: 'BH-2018-013', species: 64 },
  { id: 'SP-06', name: '北塬林缘源斑块', x: 16, y: 34, rx: 3.4, ry: 4.2, habitat: 'forest_mixed', paId: 'BH-2021-022', species: 58 },
  { id: 'SP-07', name: '北塬沟谷源斑块', x: 22, y: 24, rx: 3.0, ry: 2.6, habitat: 'shrub', paId: 'BH-2021-022', species: 47 },
  { id: 'SP-08', name: '清溪河北岸源斑块', x: 50, y: 38, rx: 3.8, ry: 2.8, habitat: 'wetland', paId: 'BH-2014-007', species: 79 },
  { id: 'SP-09', name: '清溪河湿地核心源斑块', x: 54, y: 30, rx: 4.6, ry: 2.6, habitat: 'wetland', paId: 'BH-2014-007', species: 102 },
  { id: 'SP-10', name: '清溪河东段湿地源斑块', x: 64, y: 27, rx: 3.6, ry: 2.2, habitat: 'wetland', paId: 'BH-2014-007', species: 66 },
  { id: 'SP-11', name: '白鹭洲湿地源斑块', x: 96, y: 24, rx: 4.0, ry: 2.6, habitat: 'wetland', paId: 'BH-2019-031', species: 91 },
  { id: 'SP-12', name: '白鹭洲林岛源斑块', x: 102, y: 28, rx: 2.6, ry: 2.0, habitat: 'forest_mixed', paId: 'BH-2019-031', species: 52 },
  { id: 'SP-13', name: '青岚台地源斑块', x: 44, y: 58, rx: 3.2, ry: 2.6, habitat: 'forest_mixed', species: 55 },
  { id: 'SP-14', name: '石门沟源斑块', x: 70, y: 50, rx: 3.0, ry: 2.4, habitat: 'forest_evergreen', species: 49 },
  { id: 'SP-15', name: '东部丘陵源斑块', x: 104, y: 48, rx: 3.4, ry: 2.8, habitat: 'shrub', species: 43 },
  { id: 'SP-16', name: '南塬灌丛源斑块', x: 30, y: 16, rx: 3.6, ry: 2.4, habitat: 'shrub', species: 38 },
  { id: 'SP-17', name: '青溪南滩源斑块', x: 48, y: 18, rx: 3.2, ry: 2.0, habitat: 'grass', species: 41 },
  { id: 'SP-18', name: '西河源头源斑块', x: 10, y: 72, rx: 3.0, ry: 2.6, habitat: 'forest_evergreen', paId: 'BH-2011-001', species: 57 },
  { id: 'SP-19', name: '云峰岭源斑块', x: 60, y: 72, rx: 3.8, ry: 2.8, habitat: 'forest_evergreen', species: 62 },
  { id: 'SP-20', name: '东林源斑块', x: 110, y: 66, rx: 3.2, ry: 2.6, habitat: 'forest_mixed', species: 44 },
  { id: 'SP-21', name: '中峰源斑块', x: 66, y: 60, rx: 3.4, ry: 2.6, habitat: 'forest_mixed', species: 51 },
  { id: 'SP-22', name: '柳湾湿地源斑块', x: 78, y: 16, rx: 3.2, ry: 2.0, habitat: 'wetland', species: 59 },
  { id: 'SP-23', name: '西坡草甸源斑块', x: 12, y: 44, rx: 2.8, ry: 2.4, habitat: 'grass', paId: 'BH-2021-022', species: 33 },
  { id: 'SP-24', name: '鹿角岭源斑块', x: 84, y: 40, rx: 3.0, ry: 2.4, habitat: 'forest_mixed', species: 46 },
  { id: 'SP-25', name: '后沟源斑块', x: 56, y: 12, rx: 3.0, ry: 2.0, habitat: 'shrub', species: 35 },
  { id: 'SP-26', name: '青岚北翼关键斑块', x: 43.2, y: 47.6, rx: 1.5, ry: 1.1, habitat: 'forest_mixed', paId: 'BH-2011-001', species: 27 }
]

const PLACE_NAMES = ['青岚', '云岭', '清溪', '石鼓', '北塬', '白鹭', '石门', '鹿角', '柳湾', '南塬', '后沟', '云峰', '东林', '中峰', '西河', '石臼', '松坡', '桐木', '箬竹', '苍坪']
const HABITAT_SHORT: Record<HabitatKey, string> = {
  forest_evergreen: '常绿阔叶林斑', forest_mixed: '针阔混交林斑', shrub: '灌丛斑块',
  grass: '草甸斑块', wetland: '湿地斑块', water: '水面斑块', farmland: '耕地斑块', built: '建设斑块'
}

function buildSourcePatches(habitatAt: (x: number, y: number) => HabitatKey, gridA: Float32Array): Patch[] {
  const cw = WORLD_W / GW
  const ch = WORLD_H / GH
  const gridVal = (x: number, y: number) => {
    const ix = clamp(Math.floor(x / cw), 0, GW - 1)
    const iy = clamp(Math.floor(y / ch), 0, GH - 1)
    return gridA[iy * GW + ix]
  }
  return SOURCE_SPECS.map((s, i) => {
    const ring = blobRing(s.x, s.y, s.rx, s.ry, 18, mulberry32(7000 + i * 131), 0.16)
    const c = ringCentroid(ring)
    return {
      id: s.id, name: s.name, kind: 'source' as const,
      habitat: habitatAt(s.x, s.y) === 'built' || habitatAt(s.x, s.y) === 'water' ? s.habitat : s.habitat,
      ring, cx: c[0], cy: c[1], areaKm2: ringArea(ring),
      paId: s.paId, resistance: gridVal(s.x, s.y), species: s.species, notable: true
    }
  })
}

/** 几万一般斑块：抖动格网 + 生境抽样 + 不规则环 */
function buildGeneralPatches(
  habitatAt: (x: number, y: number) => HabitatKey,
  pas: ProtectedArea[],
  sourceRings: Patch[],
  gridA: Float32Array,
  onProgress: (p: number) => void
): Patch[] {
  const rnd = mulberry32(4469531)
  const patches: Patch[] = []
  const cell = 0.55
  const cols = Math.ceil(WORLD_W / cell)
  const rows = Math.ceil(WORLD_H / cell)
  const cw = WORLD_W / GW
  const ch = WORLD_H / GH
  const gridVal = (x: number, y: number) => {
    const ix = clamp(Math.floor(x / cw), 0, GW - 1)
    const iy = clamp(Math.floor(y / ch), 0, GH - 1)
    return gridA[iy * GW + ix]
  }
  const emitProb: Record<HabitatKey, number> = {
    forest_evergreen: 0.96, forest_mixed: 0.92, wetland: 0.9, shrub: 0.86,
    grass: 0.8, farmland: 0.5, water: 0, built: 0.06
  }
  let seq = 100001
  let notableSeq = 0
  const total = cols * rows
  let done = 0
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      done++
      const x = (ix + 0.5) * cell + (rnd() - 0.5) * cell * 0.5
      const y = (iy + 0.5) * cell + (rnd() - 0.5) * cell * 0.5
      if (x < 0.3 || y < 0.3 || x > WORLD_W - 0.3 || y > WORLD_H - 0.3) continue
      const h = habitatAt(x, y)
      if (rnd() > emitProb[h]) continue
      // 避开源斑块内部
      let inSource = false
      for (const sp of sourceRings) {
        if (Math.abs(sp.cx - x) < 6 && Math.abs(sp.cy - y) < 6 && pointInRing([x, y], sp.ring)) { inSource = true; break }
      }
      if (inSource) continue
      const nV = 5 + ((rnd() * 3) | 0)
      const rad = cell * (0.4 + rnd() * 0.2)
      const ring = blobRing(x, y, rad * (0.85 + rnd() * 0.4), rad * (0.85 + rnd() * 0.4), nV, rnd, 0.3)
      const c = ringCentroid(ring)
      const pa = pas.find((p) => pointInRing([c[0], c[1]], p.ring))
      const isNotable = rnd() < 0.006 && h !== 'farmland'
      let name = `${HABITAT_SHORT[h]} ${String(seq).slice(-5)}`
      if (isNotable) {
        notableSeq++
        const place = PLACE_NAMES[(notableSeq * 7 + ix) % PLACE_NAMES.length]
        name = `${place}${HABITAT_SHORT[h]}·${String(notableSeq).padStart(3, '0')}`
      }
      patches.push({
        id: `PB-${seq++}`,
        name,
        kind: 'general',
        habitat: h,
        ring,
        cx: c[0], cy: c[1],
        areaKm2: ringArea(ring),
        paId: pa?.id,
        resistance: gridVal(c[0], c[1]),
        notable: isNotable
      })
    }
    if (iy % 24 === 0) onProgress(0.35 + (iy / rows) * 0.5)
  }
  // 夹点两侧的命名关键一般斑块（道路切分叙事）
  const flank: Array<[string, string, number, number, HabitatKey, string]> = [
    ['PB-200231', '青岚北坡针阔混交林斑', 43.4, 47.4, 'forest_mixed', 'BH-2011-001'],
    ['PB-200232', '青岚南坡常绿阔叶林斑', 46.0, 42.6, 'forest_evergreen', 'BH-2014-007']
  ]
  for (const [id, name, x, y, h, paId] of flank) {
    const ring = blobRing(x, y, 1.25, 0.95, 12, mulberry32(id.charCodeAt(3) * 99), 0.2)
    const c = ringCentroid(ring)
    patches.push({
      id, name, kind: 'general', habitat: h, ring, cx: c[0], cy: c[1],
      areaKm2: ringArea(ring), paId, resistance: gridVal(x, y), notable: true
    })
  }
  return patches
}

// ---------------------------------------------------------------- 物种点位
const SPECIES_POOL: Array<[string, string, SpeciesPoint['group'], HabitatKey, string]> = [
  ['红腹锦鸡', 'Chrysolophus pictus', 'bird', 'forest_mixed', '#e85d75'],
  ['白鹇', 'Lophura nycthemera', 'bird', 'forest_evergreen', '#f4a261'],
  ['白鹭', 'Egretta garzetta', 'bird', 'wetland', '#5b8def'],
  ['鸳鸯', 'Aix galericulata', 'bird', 'wetland', '#7e57c2'],
  ['中华秋沙鸭', 'Mergus squamatus', 'bird', 'water', '#26a69a'],
  ['林麝', 'Moschus berezovskii', 'mammal', 'forest_evergreen', '#8d6e63'],
  ['豹猫', 'Prionailurus bengalensis', 'mammal', 'shrub', '#a1887f'],
  ['中华斑羚', 'Naemorhedus griseus', 'mammal', 'forest_mixed', '#6d4c41'],
  ['黑斑蛙', 'Pelophylax nigromaculatus', 'amphibian', 'wetland', '#66bb6a'],
  ['中国大鲵', 'Andrias davidianus', 'amphibian', 'water', '#00897b'],
  ['南方红豆杉', 'Taxus chinensis var. mairei', 'plant', 'forest_evergreen', '#2e7d32'],
  ['珙桐', 'Davidia involucrata', 'plant', 'forest_mixed', '#558b2f']
]
export const SPECIES_COLORS: Record<SpeciesPoint['group'], string> = {
  bird: '#e85d75', mammal: '#8d6e63', amphibian: '#26a69a', plant: '#2e7d32'
}

function buildSpecies(habitatAt: (x: number, y: number) => HabitatKey, pas: ProtectedArea[]): SpeciesPoint[] {
  const rnd = mulberry32(4469588)
  const pts: SpeciesPoint[] = []
  let id = 1
  let attempts = 0
  while (pts.length < 230 && attempts < 4000) {
    attempts++
    const x = 2 + rnd() * (WORLD_W - 4)
    const y = 2 + rnd() * (WORLD_H - 4)
    const h = habitatAt(x, y)
    // 按生境亲和选物种
    const candidates = SPECIES_POOL.filter((s) => s[3] === h)
    const pool = candidates.length ? candidates : SPECIES_POOL.filter((s) => s[3] === 'forest_mixed' || s[3] === 'wetland')
    const sp = pool[(rnd() * pool.length) | 0]
    const pa = pas.find((p) => pointInRing([x, y], p.ring))
    pts.push({
      id: `SPP-${String(id++).padStart(4, '0')}`,
      species: sp[0], latin: sp[1], group: sp[2],
      x, y, paId: pa?.id
    })
  }
  return pts
}

// ---------------------------------------------------------------- 廊道与夹点
interface CorridorSpec { id: string; name: string; from: string; to: string; way: Pt[]; key?: boolean }
const CORRIDOR_SPECS: CorridorSpec[] = [
  { id: 'C-01', name: '云岭山脊廊道', from: 'SP-01', to: 'SP-18', way: [[20, 70], [14, 71]] },
  { id: 'C-02', name: '云岭西麓廊道', from: 'SP-01', to: 'SP-02', way: [[22, 64]] },
  { id: 'C-03', name: '北塬林缘廊道', from: 'SP-02', to: 'SP-06', way: [[16, 52], [15, 44]] },
  { id: 'C-04', name: '北塬沟谷廊道', from: 'SP-06', to: 'SP-07', way: [[18, 30]] },
  { id: 'C-05', name: '西坡草甸廊道', from: 'SP-06', to: 'SP-23', way: [[13, 39]] },
  { id: 'C-06', name: '青岚台地廊道', from: 'SP-13', to: 'SP-21', way: [[52, 59], [59, 60]] },
  {
    id: 'C-07', name: '青岚跨河廊道', from: 'SP-03', to: 'SP-08', key: true,
    way: [[41, 50], [43.2, 47.2], [44.6, 45.0], [46.2, 42.4], [48, 40]]
  },
  { id: 'C-08', name: '云岭南伸廊道', from: 'SP-03', to: 'SP-13', way: [[40, 55]] },
  { id: 'C-09', name: '青溪北岸廊道', from: 'SP-08', to: 'SP-09', way: [[52, 35]] },
  { id: 'C-10', name: '清溪湿地主廊道', from: 'SP-09', to: 'SP-10', way: [[59, 28.5]] },
  { id: 'C-11', name: '青溪下游廊道', from: 'SP-10', to: 'SP-22', way: [[70, 24], [74, 20]] },
  { id: 'C-12', name: '柳湾—白鹭洲廊道', from: 'SP-22', to: 'SP-11', way: [[84, 19], [90, 21]] },
  { id: 'C-13', name: '白鹭洲林岛廊道', from: 'SP-11', to: 'SP-12', way: [[99, 26]] },
  { id: 'C-14', name: '石鼓岭南麓廊道', from: 'SP-04', to: 'SP-05', way: [[89, 60]] },
  { id: 'C-15', name: '鹿角岭廊道', from: 'SP-05', to: 'SP-24', way: [[85, 48]] },
  { id: 'C-16', name: '东部丘陵廊道', from: 'SP-24', to: 'SP-15', way: [[92, 44], [99, 46]] },
  { id: 'C-17', name: '中峰—石鼓廊道', from: 'SP-21', to: 'SP-04', way: [[74, 62], [82, 63]] },
  { id: 'C-18', name: '云峰岭—中峰廊道', from: 'SP-19', to: 'SP-21', way: [[63, 66]] },
  { id: 'C-19', name: '南塬东西廊道', from: 'SP-16', to: 'SP-17', way: [[38, 17]] },
  { id: 'C-20', name: '南塬—后沟廊道', from: 'SP-16', to: 'SP-25', way: [[42, 14], [50, 12.5]] },
  { id: 'C-21', name: '柳湾—后沟廊道', from: 'SP-22', to: 'SP-25', way: [[68, 14]] },
  { id: 'C-22', name: '东林—石鼓廊道', from: 'SP-20', to: 'SP-04', way: [[102, 65]] }
]

function buildCorridorsAndPinches(sourcePatches: Patch[], roads: Road[]): { corridors: Corridor[]; pinches: PinchPoint[] } {
  const byId = new Map(sourcePatches.map((p) => [p.id, p]))
  const corridors: Corridor[] = CORRIDOR_SPECS.map((spec) => {
    const a = byId.get(spec.from)!
    const b = byId.get(spec.to)!
    const raw: Pt[] = [[a.cx, a.cy], ...spec.way, [b.cx, b.cy]]
    const path = smoothPath(raw, 10)
    return {
      id: spec.id, name: spec.name, fromId: spec.from, toId: spec.to,
      fromName: a.name, toName: b.name, path,
      lengthKm: pathLength(path), widthKm: spec.key ? 0.6 : 0.35,
      key: !!spec.key, status: spec.key ? 'cut' : 'planned'
    }
  })
  // 廊道 × 道路交点 → 夹点（去重）
  const pinches: PinchPoint[] = []
  let ppSeq = 1
  for (const c of corridors) {
    const hits: Pt[] = []
    for (const rd of roads) {
      const hs = polylineIntersections(c.path, rd.ring)
      for (const h of hs) {
        if (hits.every((q) => Math.hypot(q[0] - h[0], q[1] - h[1]) > 0.9)) hits.push(h)
      }
    }
    hits.slice(0, 3).forEach((h, i) => {
      const roadHere = roads.find((rd) => distToPolyline(h, rd.ring) < 0.2)
      const isCut = c.key && roadHere?.id === 'RD-G321'
      const severity: PinchPoint['severity'] = isCut ? 'high' : roadHere?.cls === 'highway_new' || roadHere?.cls === 'provincial' ? 'mid' : 'low'
      pinches.push({
        id: `PP-${String(ppSeq++).padStart(2, '0')}`,
        name: isCut ? '青岚夹点 · G321 新建省道切割' : `${c.name}×${roadHere?.name?.split(' ')[0] ?? '道路'}交叉夹点`,
        x: h[0], y: h[1], corridorId: c.id,
        kind: isCut ? 'road_cut' : 'crossing',
        roadId: roadHere?.id, severity, cut: !!isCut,
        note: isCut
          ? '廊道中段最窄瓶颈被在建 G321 省道截断，夹点两侧源/关键斑块连通性中断，需设置动物通道并补植踏脚石。'
          : '廊道与道路交叉，建议增设下穿通道与防护林带。'
      })
    })
  }
  return { corridors, pinches }
}

function buildStones(): SteppingStone[] {
  return [
    { id: 'TS-01', name: '踏脚石 T-01 青岚北翼', x: 43.4, y: 47.0, areaKm2: 0.18, note: '利用青岚北坡关键斑块向南延伸，补植乡土常绿阔叶树。' },
    { id: 'TS-02', name: '踏脚石 T-02 夹点东侧', x: 46.9, y: 45.9, areaKm2: 0.12, note: 'G321 东侧小型林间岛，配合路桥下穿通道形成跳跃节点。' },
    { id: 'TS-03', name: '踏脚石 T-03 青岚南翼', x: 45.0, y: 43.2, areaKm2: 0.22, note: '衔接青岚南坡常绿阔叶林斑与清溪河北岸源斑块。' }
  ]
}

// ---------------------------------------------------------------- 总构建
export async function buildScene(onProgress?: (p: number, label: string) => void): Promise<SceneData> {
  const report = (p: number, label: string) => { onProgress?.(p, label) }
  report(0.04, '正在载入林业部门保护地边界…')
  const protectedAreas = buildProtectedAreas()
  await frame()

  report(0.14, '正在解译遥感生境类型（河流 / 道路 / 植被）…')
  const rivers = buildRivers()
  const roads = buildRoads()
  const habitatAt = makeHabitatSampler(protectedAreas, rivers, roads)
  // A 版（道路干扰前）：G321 尚为规划线位，其线位不产生建成区与生境切割
  const habitatAtA = makeHabitatSampler(protectedAreas, rivers, roads, { ignoreRoadIds: new Set(['RD-G321']) })
  const habitatAtVersion = (v: 'A' | 'B') => (v === 'A' ? habitatAtA : habitatAt)
  await frame()

  report(0.26, '正在计算两版阻力赋值面（320×240 网格）…')
  const gridA = computeResistanceGrid(COST_A, habitatAtA, roads, 'A')
  const gridB = computeResistanceGrid(COST_B, habitatAt, roads, 'B')
  await frame()

  report(0.34, '正在按生境类型划定源斑块…')
  const sourcePatches = buildSourcePatches(habitatAt, gridA)
  await frame()

  report(0.4, '正在铺绘几万一般斑块（抖动格网切割）…')
  const generalPatches = buildGeneralPatches(habitatAt, protectedAreas, sourcePatches, gridA, (p) => {
    report(0.4 + p * 0.5, `正在铺绘一般斑块 ${Math.round(p * 100)}%`)
  })
  await frame()

  report(0.92, '正在挂接物种点位、构建廊道网络与夹点…')
  const species = buildSpecies(habitatAt, protectedAreas)
  const { corridors, pinches } = buildCorridorsAndPinches(sourcePatches, roads)
  const stones = buildStones()
  await frame()

  const patches = [...sourcePatches, ...generalPatches]
  const versions: Record<'A' | 'B', ResistanceVersion> = {
    A: { key: 'A', label: '方案 A · 道路干扰前基准赋值', desc: '按遥感生境类型的基准阻力参数；G321 尚为规划线位，不产生阻隔。', habitatCost: { ...COST_A }, grid: gridA, gw: GW, gh: GH },
    B: { key: 'B', label: '方案 B · 新建道路干扰后赋值', desc: '重新标定地类阻力，并叠加 G321 新建省道强阻隔及其缓冲干扰。', habitatCost: { ...COST_B }, grid: gridB, gw: GW, gh: GH }
  }
  const stats = {
    patchTotal: patches.length,
    sourceTotal: sourcePatches.length,
    generalTotal: generalPatches.length,
    paTotal: protectedAreas.length,
    corridorTotal: corridors.length,
    pinchTotal: pinches.length,
    stoneTotal: stones.length,
    speciesTotal: species.length,
    areaKm2: WORLD_W * WORLD_H
  }
  report(1, '数据场景构建完成')
  return {
    regionName: '青岚流域生态廊道规划区',
    protectedAreas, patches, sourcePatches, roads, rivers, species,
    corridors, pinches, stones, versions,
    habitatDefs: HABITAT_DEFS, stats,
    habitatAt,
    habitatAtVersion
  }
}

export { GW as GRID_W, GH as GRID_H, DEFAULT_THRESHOLDS }
