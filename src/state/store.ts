// 全局响应式状态与跨组件联动（Vue reactive 单例）
import { reactive } from 'vue'
import type { SceneData, Patch } from '../types'
import { DEFAULT_THRESHOLDS } from '../types'
import { buildScene, computeResistanceGrid } from '../data/scene'
import type { MapRenderer } from '../map/renderer'

export type PaneId = 'main' | 'left' | 'right'
export type LayerKey = 'band' | 'patchFill' | 'patchOutline' | 'paBoundary' | 'roads' | 'rivers' | 'corridors' | 'species' | 'labels' | 'clusters' | 'stones'

export interface ToastMsg { id: number; text: string; kind: 'info' | 'ok' | 'err' }

export interface AppState {
  ready: boolean
  bootProgress: number
  bootLabel: string
  scene: SceneData | null
  sceneRev: number // 数据导入后递增，触发渲染器重建
  mode: 'single' | 'split'
  mainVersion: 'A' | 'B'
  splitLeftVersion: 'A' | 'B'
  splitRightVersion: 'A' | 'B'
  thresholds: number[]
  thresholdsLinked: boolean
  layers: Record<LayerKey, boolean>
  selectedPatchId: string | null
  selectedCorridorId: string | null
  selectedPinchId: string | null
  selectedSpeciesId: string | null
  selectedStoneId: string | null
  scenario: boolean // 道路切割情景高亮
  syncCameras: boolean // 分屏视角联动
  leftOpen: boolean
  rightOpen: boolean
  rightTab: 'patches' | 'charts' | 'corridors'
  listQuery: string
  listHabitat: string // 'all' | HabitatKey
  listKind: 'all' | 'source' | 'general'
  listPa: string // 'all' | paId
  paramsVersion: 'A' | 'B'
  importOpen: boolean
  toast: ToastMsg | null
  hoverInfo: { x: number; y: number; title: string; sub: string } | null
  cursor: { x: number; y: number; k: number }
  fps: number
  tourStep: number
}

export const store = reactive<AppState>({
  ready: false,
  bootProgress: 0,
  bootLabel: '初始化…',
  scene: null,
  sceneRev: 0,
  mode: 'single',
  mainVersion: 'A',
  splitLeftVersion: 'A',
  splitRightVersion: 'B',
  thresholds: [...DEFAULT_THRESHOLDS],
  thresholdsLinked: true,
  layers: {
    band: true,
    patchFill: true,
    patchOutline: true,
    paBoundary: true,
    roads: true,
    rivers: true,
    corridors: true,
    species: true,
    labels: true,
    clusters: true,
    stones: true
  },
  selectedPatchId: null,
  selectedCorridorId: null,
  selectedPinchId: null,
  selectedSpeciesId: null,
  selectedStoneId: null,
  scenario: false,
  syncCameras: false,
  leftOpen: true,
  rightOpen: true,
  rightTab: 'patches',
  listQuery: '',
  listHabitat: 'all',
  listKind: 'all',
  listPa: 'all',
  paramsVersion: 'A',
  importOpen: false,
  toast: null,
  hoverInfo: null,
  cursor: { x: 0, y: 0, k: 12 },
  fps: 60,
  tourStep: -1
})

let toastSeq = 0
export function toast(text: string, kind: ToastMsg['kind'] = 'info') {
  const id = ++toastSeq
  store.toast = { id, text, kind }
  setTimeout(() => {
    if (store.toast?.id === id) store.toast = null
  }, 3600)
}

// ------------------------------------------------------------ 地图实例注册表
const views = new Map<PaneId, MapRenderer>()
export function registerView(id: PaneId, r: MapRenderer) {
  views.set(id, r)
}
export function unregisterView(id: PaneId) {
  views.delete(id)
}
export function getView(id: PaneId) {
  return views.get(id)
}
export function allViews(): MapRenderer[] {
  return [...views.values()]
}

/** 让除 except 外的地图定位到某斑块（分屏同步定位） */
export function locatePatchEverywhere(patch: Patch, except?: PaneId, zoom?: number) {
  for (const [id, r] of views) {
    if (id === except) continue
    r.flyTo(patch.cx, patch.cy, zoom)
  }
}
export function locatePointEverywhere(x: number, y: number, k?: number, except?: PaneId) {
  for (const [id, r] of views) {
    if (id === except) continue
    r.flyTo(x, y, k)
  }
}

// ------------------------------------------------------------ 启动
export async function bootScene() {
  if (store.scene) {
    store.ready = true
    return
  }
  const scene = await buildScene((p, label) => {
    store.bootProgress = p
    store.bootLabel = label
  })
  store.scene = scene
  store.ready = true
  store.bootProgress = 1
  // 默认选中重点廊道端点之一？不自动选，先给全区全景
}

// ------------------------------------------------------------ 选择动作
export function selectPatch(id: string | null, opts: { fly?: boolean; source?: PaneId | 'list' } = {}) {
  store.selectedPatchId = id
  store.selectedSpeciesId = null
  store.selectedStoneId = null
  if (!id || !store.scene) return
  const p = store.scene.patches.find((q) => q.id === id)
  if (!p) return
  if (opts.fly || opts.source === 'list') {
    for (const [pid, r] of views) {
      if (opts.source && opts.source !== 'list' && pid === opts.source) continue
      r.flyTo(p.cx, p.cy)
    }
  } else if (opts.source && opts.source !== 'list') {
    // 图上点选：另一侧同步定位
    locatePatchEverywhere(p, opts.source)
  }
  // 源斑块 → 廊道与夹点联动高亮（渲染器直接读 store 派生）
  if (p.kind === 'source') {
    const corr = store.scene.corridors.filter((c) => c.fromId === p.id || c.toId === p.id)
    if (corr.length === 1) store.selectedCorridorId = corr[0].id
  }
}

export function selectCorridor(id: string | null, fly = true) {
  store.selectedCorridorId = id
  store.selectedPinchId = null
  if (!id || !store.scene) return
  const c = store.scene.corridors.find((q) => q.id === id)
  if (c && fly) {
    const mid = c.path[Math.floor(c.path.length / 2)]
    locatePointEverywhere(mid[0], mid[1], 26)
  }
}

export function selectPinch(id: string | null) {
  store.selectedPinchId = id
  if (!id || !store.scene) return
  const pp = store.scene.pinches.find((q) => q.id === id)
  if (pp) {
    store.selectedCorridorId = pp.corridorId
    locatePointEverywhere(pp.x, pp.y, 60)
  }
}

export function selectSpecies(id: string | null) {
  store.selectedSpeciesId = id
  if (id && store.scene) {
    const s = store.scene.species.find((q) => q.id === id)
    if (s) locatePointEverywhere(s.x, s.y, 80)
  }
}

export function selectStone(id: string | null) {
  store.selectedStoneId = id
  if (id && store.scene) {
    const s = store.scene.stones.find((q) => q.id === id)
    if (s) locatePointEverywhere(s.x, s.y, 90)
  }
}

export function clearSelection() {
  store.selectedPatchId = null
  store.selectedCorridorId = null
  store.selectedPinchId = null
  store.selectedSpeciesId = null
  store.selectedStoneId = null
}

/** 当前需要高亮的廊道 id 集合（源斑块联动 + 显式选中） */
export function activeCorridorIds(): Set<string> {
  const set = new Set<string>()
  if (store.selectedCorridorId) set.add(store.selectedCorridorId)
  if (store.selectedPatchId && store.scene) {
    const p = store.scene.patches.find((q) => q.id === store.selectedPatchId)
    if (p?.kind === 'source') {
      for (const c of store.scene.corridors) {
        if (c.fromId === p.id || c.toId === p.id) set.add(c.id)
      }
    }
  }
  if (store.scenario) set.add('C-07')
  return set
}

export function activePinchIds(): Set<string> {
  const set = new Set<string>()
  if (store.selectedPinchId) set.add(store.selectedPinchId)
  const corr = activeCorridorIds()
  if (store.scene) {
    for (const pp of store.scene.pinches) if (corr.has(pp.corridorId)) set.add(pp.id)
  }
  return set
}

// ------------------------------------------------------------ 阈值
export function setThreshold(i: number, v: number) {
  const t = [...store.thresholds]
  const lo = i === 0 ? 0 : t[i - 1] + 1
  const hi = i === t.length - 1 ? 100 : t[i + 1] - 1
  t[i] = Math.round(Math.max(lo, Math.min(hi, v)))
  store.thresholds = t
}

export function resetThresholds(preset: 'equal' | 'quantile' | 'default' = 'default') {
  if (preset === 'default') {
    store.thresholds = [...DEFAULT_THRESHOLDS]
    return
  }
  if (!store.scene) return
  const grid = store.scene.versions[store.paramsVersion].grid
  const vals = Array.from(grid).sort((a, b) => a - b)
  if (preset === 'equal') {
    store.thresholds = [14, 28, 42, 56, 70, 84]
  } else {
    const q = (f: number) => vals[Math.floor(vals.length * f)]
    store.thresholds = [0.14, 0.28, 0.42, 0.56, 0.7, 0.84].map((f) => Math.round(q(f)))
  }
  toast('阻力分级阈值已按分位数重新计算', 'ok')
}

/** 参数表修改后重算某版阻力网格 */
export function applyCostParams(version: 'A' | 'B') {
  if (!store.scene) return
  const v = store.scene.versions[version]
  const sampler = store.scene.habitatAtVersion(version)
  v.grid = computeResistanceGrid(v.habitatCost, sampler, store.scene.roads, version)
  store.sceneRev++
  toast(`方案 ${version} 阻力赋值参数已应用，阻力面已重算`, 'ok')
}

// ------------------------------------------------------------ 情景与模式
export function enterScenario() {
  store.mode = 'split'
  store.scenario = true
  store.rightTab = 'corridors'
  store.thresholds = [...DEFAULT_THRESHOLDS]
  store.layers.labels = true
  store.layers.clusters = true
  // 选中青岚廊道北端源斑块，触发廊道+夹点联动
  selectPatch('SP-03', { source: 'list' })
  setTimeout(() => {
    locatePointEverywhere(44.6, 45.0, 52)
    store.selectedPinchId = 'PP-01'
    store.selectedCorridorId = 'C-07'
  }, 250)
  toast('已进入「G321 新建道路切割夹点」分屏比对情景：左=干扰前，右=干扰后', 'ok')
}

export function exitScenario() {
  store.scenario = false
}

export function toggleMode(mode: 'single' | 'split') {
  store.mode = mode
  if (mode === 'split') {
    store.splitLeftVersion = 'A'
    store.splitRightVersion = store.scenario ? 'B' : 'B'
  }
}

// ------------------------------------------------------------ 导入（真实解析）
export function importProtectedAreas(features: any[], opts: { replace?: boolean } = {}) {
  if (!store.scene) return
  const pas: SceneData['protectedAreas'] = []
  let idx = 0
  for (const f of features) {
    const geom = f.geometry || f
    if (!geom || geom.type !== 'Polygon') continue
    const coords = geom.coordinates?.[0] || geom.ring
    if (!coords || coords.length < 3) continue
    let ring = coords.map((c: number[]) => [c[0], c[1]] as [number, number])
    // 经纬度 → 局部 km 坐标自动配准（若检测到地理坐标范围）
    const xs = ring.map((p) => p[0]); const ys = ring.map((p) => p[1])
    const lonSpan = Math.max(...xs) - Math.min(...xs)
    const latSpan = Math.max(...ys) - Math.min(...ys)
    if (Math.max(...xs) > 180 || (Math.min(...xs) < 180 && lonSpan < 10 && Math.max(...ys) < 90 && Math.min(...ys) > -90 && latSpan < 10 && Math.max(...xs) > 70)) {
      const minX = Math.min(...xs); const maxX = Math.max(...xs)
      const minY = Math.min(...ys); const maxY = Math.max(...ys)
      ring = ring.map(([x, y]) => [
        ((x - minX) / (maxX - minX || 1)) * 110 + 5,
        ((y - minY) / (maxY - minY || 1)) * 80 + 5
      ] as [number, number])
    }
    const props = f.properties || {}
    idx++
    pas.push({
      id: props.id || props.bh || `BH-IMP-${String(idx).padStart(3, '0')}`,
      name: props.name || props.mc || `导入保护地 ${idx}`,
      level: props.level || props.jb || '待分级',
      type: props.type || props.lx || '保护地边界',
      ring, label: ring[0], areaKm2: 0
    })
  }
  if (!pas.length) { toast('未解析到 Polygon 保护地边界', 'err'); return }
  if (opts.replace) store.scene.protectedAreas = pas
  else store.scene.protectedAreas.push(...pas)
  store.sceneRev++
  toast(`已导入 ${pas.length} 个林业保护地边界`, 'ok')
}

export function importSpecies(rows: Array<{ species?: string; name?: string; lng?: number; lat?: number; x?: number; y?: number; group?: string }>) {
  if (!store.scene) return
  let n = 0
  for (const r of rows) {
    let x = r.x; let y = r.y
    if ((x == null || y == null) && r.lng != null && r.lat != null) {
      x = ((r.lng - 108) / 12) * 110 + 5
      y = ((r.lat - 28) / 8) * 80 + 5
    }
    if (x == null || y == null) continue
    const group = (r.group as any) || 'bird'
    store.scene.species.push({
      id: `SPP-IMP-${String(store.scene.species.length + 1).padStart(4, '0')}`,
      species: r.species || r.name || '未命名物种',
      latin: '', group, x: Number(x), y: Number(y)
    })
    n++
  }
  store.sceneRev++
  toast(`已导入 ${n} 个物种点位`, n ? 'ok' : 'err')
}

export function importParams(json: any) {
  if (!store.scene) return
  let n = 0
  if (json.thresholds && Array.isArray(json.thresholds)) {
    store.thresholds = json.thresholds.slice(0, 6).map(Number)
    n++
  }
  const cost = json.habitatCost || json.cost || json.params
  if (cost) {
    for (const vk of ['A', 'B'] as const) {
      for (const k of Object.keys(store.scene.versions[vk].habitatCost)) {
        if (cost[k] != null) store.scene.versions[vk].habitatCost[k] = Number(cost[k])
      }
    }
    applyCostParams(store.paramsVersion)
    n++
  }
  toast(n ? '阻力赋值参数已导入并应用' : '参数文件中未识别到 thresholds / habitatCost', n ? 'ok' : 'err')
}
