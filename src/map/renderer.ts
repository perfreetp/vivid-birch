// 高性能地图渲染内核：Canvas2D + Path2D 分层缓存
// - 几万斑块：按生境合并为少量 Path2D 批量填充/描边，空间网格命中
// - 七级阻力色带：按当前阈值把网格格网合并为 7 条矢量 Path2D，缩放始终锐利
// - 相机：k(px/km) + 中心世界坐标；DPR 自适应；缩放平移 rAF 脏渲染
// - 标签：屏幕空间贪心碰撞避让；密集点/斑块名锚点聚类
import {
  SceneData, Patch, Cluster, ClusterItem, ProtectedArea, Road, Corridor,
  CLASS_COLORS, HabitatKey
} from '../types'
import { store, activeCorridorIds, activePinchIds, LayerKey } from '../state/store'
import { clamp, pointInRing, distToPolyline, distToSegment, Pt } from '../data/util'

export interface Camera { k: number; cx: number; cy: number }
export type HitKind = 'patch' | 'cluster' | 'pinch' | 'stone' | 'species' | 'corridor' | 'pa' | 'road'
export interface HitResult {
  kind: HitKind
  id?: string
  cluster?: Cluster
  sx: number
  sy: number
}
export interface HoverInfo { x: number; y: number; title: string; sub: string }

interface Cache {
  band: Path2D[]
  bandSig: string
  genFill: Partial<Record<HabitatKey, Path2D>>
  srcFill: Partial<Record<HabitatKey, Path2D>>
  outlineGeneral: Path2D
  outlineSource: Path2D
  pa: { pa: ProtectedArea; path: Path2D }[]
  rivers: { id: string; path: Path2D }[]
  roads: { road: Road; path: Path2D }[]
  corridors: { c: Corridor; path: Path2D }[]
  spatial: Map<string, number[]>
  patchList: Patch[]
  clusters: Cluster[]
  markerItems: Array<{ item: ClusterItem; sx: number; sy: number; group?: string; clusterKind: 'species' | 'patch' }>
}

const BG = '#e7ece9'
const FONT = '"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif'

function ringPath(ring: Pt[]): Path2D {
  const p = new Path2D()
  p.moveTo(ring[0][0], ring[0][1])
  for (let i = 1; i < ring.length; i++) p.lineTo(ring[i][0], ring[i][1])
  p.closePath()
  return p
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export class MapRenderer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  scene: SceneData
  paneId: string
  getVersion: () => 'A' | 'B'
  cam: Camera
  W = 800
  H = 600
  dpr = 1
  private cache: Cache
  private raf = 0
  private ro: ResizeObserver | null = null
  private destroyed = false
  private dirty = true
  private anim: { from: Camera; to: Camera; t0: number; dur: number } | null = null
  private hover: HitResult | null = null
  private drag: { active: boolean; moved: boolean; x: number; y: number; lx: number; ly: number; pointerId: number } | null = null
  private pointers = new Map<number, { x: number; y: number }>()
  private pinchDist = 0
  private time = 0
  onPick: ((h: HitResult) => void) | null = null
  onHover: ((h: HoverInfo | null, sx: number, sy: number) => void) | null = null
  onCamera: ((c: Camera) => void) | null = null
  private lastCamEmit = ''

  constructor(canvas: HTMLCanvasElement, scene: SceneData, paneId: string, getVersion: () => 'A' | 'B') {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.scene = scene
    this.paneId = paneId
    this.getVersion = getVersion
    this.cam = { k: 8, cx: 60, cy: 45 }
    this.cache = this.buildCache()
    this.resize()
    this.cam = this.initialCamera()
  }

  // ------------------------------------------------------------ 缓存构建
  private buildCache(): Cache {
    const scene = this.scene
    const genFill = {} as Partial<Record<HabitatKey, Path2D>>
    const srcFill = {} as Partial<Record<HabitatKey, Path2D>>
    const outlineGeneral = new Path2D()
    const outlineSource = new Path2D()
    const spatial = new Map<string, number[]>()
    const CELL = 2
    scene.patches.forEach((p, idx) => {
      const path = ringPath(p.ring)
      if (p.kind === 'source') {
        ;(srcFill[p.habitat] ??= new Path2D()).addPath(path)
        outlineSource.addPath(path)
      } else {
        ;(genFill[p.habitat] ??= new Path2D()).addPath(path)
        outlineGeneral.addPath(path)
      }
      const cx = Math.floor(p.cx / CELL)
      const cy = Math.floor(p.cy / CELL)
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const key = `${gx},${gy}`
          const arr = spatial.get(key) ?? []
          arr.push(idx)
          spatial.set(key, arr)
        }
      }
    })
    const pa = scene.protectedAreas.map((p) => ({ pa: p, path: ringPath(p.ring) }))
    const rivers = scene.rivers.map((r) => ({ id: r.id, path: ringPath(r.ring) }))
    const roads = scene.roads.map((r) => ({ road: r, path: ringPath(r.ring) }))
    const corridors = scene.corridors.map((c) => ({ c, path: ringPath(c.path) }))
    return {
      band: [], bandSig: '', genFill, srcFill, outlineGeneral, outlineSource,
      pa, rivers, roads, corridors, spatial, patchList: scene.patches,
      clusters: [], markerItems: []
    }
  }

  /** 阈值 / 版本 / 数据变化时重建七级色带 Path2D */
  private ensureBand() {
    const ver = this.getVersion()
    const sig = `${ver}|${store.thresholds.join('-')}|${store.sceneRev}`
    if (sig === this.cache.bandSig) return
    const v = this.scene.versions[ver]
    const { gw, gh, grid } = v
    const cw = 120 / gw
    const ch = 90 / gh
    const paths = Array.from({ length: 7 }, () => new Path2D())
    for (let iy = 0; iy < gh; iy++) {
      for (let ix = 0; ix < gw; ix++) {
        const val = grid[iy * gw + ix]
        let ci = 6
        for (let i = 0; i < store.thresholds.length; i++) if (val < store.thresholds[i]) { ci = i; break }
        paths[ci].rect(ix * cw, iy * ch, cw + 0.02, ch + 0.02)
      }
    }
    this.cache.band = paths
    this.cache.bandSig = sig
  }

  rebuild() {
    this.cache = this.buildCache()
    this.dirty = true
  }

  // ------------------------------------------------------------ 尺寸 / 相机
  resize() {
    const w = this.canvas.clientWidth || this.canvas.width || 800
    const h = this.canvas.clientHeight || this.canvas.height || 600
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.W = w
    this.H = h
    this.canvas.width = Math.round(w * this.dpr)
    this.canvas.height = Math.round(h * this.dpr)
    this.dirty = true
  }

  initialCamera(): Camera {
    const fit = Math.min(this.W / 120, this.H / 90)
    return { k: fit * 1.12, cx: 60, cy: 45 }
  }

  fitView(animate = true) {
    const k = Math.min(this.W / 120, this.H / 90) * 0.98
    this.flyTo(60, 45, k, animate ? 500 : 0)
  }

  flyTo(x: number, y: number, k?: number, dur = 650) {
    const to: Camera = {
      k: clamp(k ?? this.cam.k, this.kMin(), 1600),
      cx: clamp(x, -10, 130),
      cy: clamp(y, -10, 100)
    }
    if (dur <= 0) {
      this.cam = to
      this.dirty = true
      this.emitCamera(true)
      return
    }
    this.anim = { from: { ...this.cam }, to, t0: performance.now(), dur }
    this.dirty = true
  }

  kMin() {
    return Math.min(this.W / 120, this.H / 90) * 0.9
  }

  zoomAtScreen(sx: number, sy: number, factor: number) {
    const before = this.screenToWorld(sx, sy)
    const k = clamp(this.cam.k * factor, this.kMin(), 1600)
    // 保持光标下世界点不动
    const cx = before[0] - (sx - this.W / 2) / k
    const cy = before[1] + (sy - this.H / 2) / k
    this.cam = { k, cx, cy }
    this.anim = null
    this.dirty = true
    this.emitCamera(true)
  }

  setCamera(c: Camera) {
    this.cam = { k: clamp(c.k, this.kMin(), 1600), cx: c.cx, cy: c.cy }
    this.dirty = true
    this.emitCamera(true)
  }

  getCamera() { return { ...this.cam } }

  screenToWorld(sx: number, sy: number): Pt {
    return [
      this.cam.cx + (sx - this.W / 2) / this.cam.k,
      this.cam.cy - (sy - this.H / 2) / this.cam.k
    ]
  }

  project(x: number, y: number): Pt {
    return [
      (x - this.cam.cx) * this.cam.k + this.W / 2,
      this.H / 2 - (y - this.cam.cy) * this.cam.k
    ]
  }

  invalidate() { this.dirty = true }

  // ------------------------------------------------------------ 事件绑定
  attach() {
    const c = this.canvas
    c.addEventListener('wheel', this.onWheel, { passive: false })
    c.addEventListener('pointerdown', this.onPointerDown)
    c.addEventListener('pointermove', this.onPointerMove)
    c.addEventListener('pointerup', this.onPointerUp)
    c.addEventListener('pointercancel', this.onPointerUp)
    c.addEventListener('pointerleave', this.onPointerLeave)
    c.addEventListener('dblclick', this.onDblClick)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(c)
    const loop = (t: number) => {
      if (this.destroyed) return
      this.frame(t)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.ro?.disconnect()
    const c = this.canvas
    c.removeEventListener('wheel', this.onWheel)
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerUp)
    c.removeEventListener('pointerleave', this.onPointerLeave)
    c.removeEventListener('dblclick', this.onDblClick)
  }

  private localPos(e: MouseEvent | PointerEvent | WheelEvent): Pt {
    const r = this.canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const [sx, sy] = this.localPos(e)
    const factor = Math.exp(-e.deltaY * 0.0014)
    this.zoomAtScreen(sx, sy, factor)
  }

  private onDblClick = (e: MouseEvent) => {
    const [sx, sy] = this.localPos(e)
    this.zoomAtScreen(sx, sy, 1.8)
  }

  private onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture?.(e.pointerId)
    const [sx, sy] = this.localPos(e)
    this.pointers.set(e.pointerId, { x: sx, y: sy })
    if (this.pointers.size === 1) {
      this.drag = { active: true, moved: false, x: sx, y: sy, lx: sx, ly: sy, pointerId: e.pointerId }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y)
      this.drag = null
    }
  }

  private onPointerMove = (e: PointerEvent) => {
    const [sx, sy] = this.localPos(e)
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: sx, y: sy })
    // 双指捏合
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.pinchDist > 0) {
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        this.zoomAtScreen(mx, my, d / this.pinchDist)
      }
      this.pinchDist = d
      return
    }
    if (this.drag?.active && e.pointerId === this.drag.pointerId) {
      const dx = sx - this.drag.lx
      const dy = sy - this.drag.ly
      if (Math.hypot(sx - this.drag.x, sy - this.drag.y) > 4) this.drag.moved = true
      if (this.drag.moved) {
        this.cam.cx -= dx / this.cam.k
        this.cam.cy += dy / this.cam.k
        this.anim = null
        this.dirty = true
        this.emitCamera()
      }
      this.drag.lx = sx
      this.drag.ly = sy
    } else {
      // 悬停命中
      const hit = this.hitTest(sx, sy)
      this.hover = hit
      this.canvas.style.cursor = hit ? 'pointer' : 'grab'
      if (hit) {
        const info = this.describeHit(hit)
        this.onHover?.(info, sx, sy)
      } else {
        this.onHover?.(null, sx, sy)
      }
      this.dirty = true
    }
  }

  private onPointerUp = (e: PointerEvent) => {
    const wasDrag = this.drag
    this.pointers.delete(e.pointerId)
    if (this.pointers.size < 2) this.pinchDist = 0
    if (wasDrag && e.pointerId === wasDrag.pointerId) {
      const [sx, sy] = this.localPos(e)
      if (!wasDrag.moved) {
        const hit = this.hitTest(sx, sy)
        if (hit) this.onPick?.(hit)
      }
      this.drag = null
    }
    this.canvas.style.cursor = this.hover ? 'pointer' : 'grab'
  }

  private onPointerLeave = () => {
    this.hover = null
    this.onHover?.(null, 0, 0)
    this.dirty = true
  }

  private emitCamera(force = false) {
    const key = `${this.cam.k.toFixed(1)},${this.cam.cx.toFixed(2)},${this.cam.cy.toFixed(2)}`
    if (force || key !== this.lastCamEmit) {
      this.lastCamEmit = key
      this.onCamera?.({ ...this.cam })
    }
  }

  // ------------------------------------------------------------ 命中检测
  private computeClusters(): Cache['clusters'] {
    const items: Array<ClusterItem & { sx: number; sy: number; g?: string; ck: 'species' | 'patch' }> = []
    for (const s of this.scene.species) {
      const [sx, sy] = this.project(s.x, s.y)
      if (sx < -60 || sy < -60 || sx > this.W + 60 || sy > this.H + 60) continue
      items.push({ kind: 'species', id: s.id, x: s.x, y: s.y, title: s.species, sub: `${s.latin} · ${s.group}`, sx, sy, g: s.group, ck: 'species' })
    }
    if (store.layers.clusters) {
      for (const p of this.scene.patches) {
        if (!p.notable || p.kind !== 'general') continue
        const [sx, sy] = this.project(p.cx, p.cy)
        if (sx < -40 || sy < -40 || sx > this.W + 40 || sy > this.H + 40) continue
        items.push({ kind: 'patch-label', id: p.id, x: p.cx, y: p.cy, title: p.name, sub: p.id, sx, sy, ck: 'patch' })
      }
    }
    // 质心贪心聚类：新标记并入距簇心 R 内的簇并更新质心，避免单链串联成横跨区域的大簇
    const R = 46
    interface GCluster { sx: number; sy: number; items: typeof items; ck: 'species' | 'patch' | 'mixed' }
    const groups: GCluster[] = []
    for (const it of items) {
      let target: GCluster | null = null
      let bestD = R
      for (const g of groups) {
        const d = Math.hypot(g.sx - it.sx, g.sy - it.sy)
        if (d < bestD) { bestD = d; target = g }
      }
      if (target && target.items.length < 40) {
        const n = target.items.length
        target.sx += (it.sx - target.sx) / (n + 1)
        target.sy += (it.sy - target.sy) / (n + 1)
        target.items.push(it)
        if (it.ck !== target.ck) target.ck = 'mixed'
      } else {
        groups.push({ sx: it.sx, sy: it.sy, items: [it], ck: it.ck })
      }
    }
    const clusters: Cluster[] = groups.map((g) => {
      const world = this.screenToWorld(g.sx, g.sy)
      const n = g.items.length
      const hasPatch = g.items.some((i) => i.ck === 'patch')
      const hasSpecies = g.items.some((i) => i.ck === 'species')
      return {
        x: world[0], y: world[1],
        items: g.items.map((g2) => ({ kind: g2.kind, id: g2.id, x: g2.x, y: g2.y, title: g2.title, sub: g2.sub })),
        radius: n > 1 ? 10 + Math.min(12, Math.log2(n + 1) * 3.8) : 0,
        ...({ _sx: g.sx, _sy: g.sy, _mixed: hasPatch && hasSpecies, _ck: hasPatch && !hasSpecies ? 'patch' : 'species' } as any)
      }
    })
    this.cache.clusters = clusters
    return clusters
  }

  hitTest(sx: number, sy: number): HitResult | null {
    // 聚类气泡
    if (store.layers.clusters) {
      const cls = this.computeClusters()
      for (const c of cls) {
        const cs = c as any
        if (c.items.length > 1 && Math.hypot(cs._sx - sx, cs._sy - sy) < c.radius + 6) {
          return { kind: 'cluster', cluster: c, sx, sy }
        }
      }
    }
    const [wx, wy] = this.screenToWorld(sx, sy)
    const tol = 7 / this.cam.k
    // 夹点
    for (const pp of this.scene.pinches) {
      const [px, py] = this.project(pp.x, pp.y)
      if (Math.hypot(px - sx, py - sy) < 13) return { kind: 'pinch', id: pp.id, sx, sy }
    }
    // 踏脚石
    for (const st of this.scene.stones) {
      const [px, py] = this.project(st.x, st.y)
      if (Math.hypot(px - sx, py - sy) < 13) return { kind: 'stone', id: st.id, sx, sy }
    }
    // 物种点
    if (store.layers.species) {
      for (const s of this.scene.species) {
        const [px, py] = this.project(s.x, s.y)
        if (Math.hypot(px - sx, py - sy) < 9) return { kind: 'species', id: s.id, sx, sy }
      }
    }
    // 源斑块优先
    for (const p of this.scene.sourcePatches) {
      if (pointInRing([wx, wy], p.ring)) return { kind: 'patch', id: p.id, sx, sy }
    }
    // 一般斑块（空间网格 + 边界容差）
    const CELL = 2
    const gx = Math.floor(wx / CELL); const gy = Math.floor(wy / CELL)
    let best: { id: string; d: number } | null = null
    const seen = new Set<number>()
    for (let ax = gx - 1; ax <= gx + 1; ax++) {
      for (let ay = gy - 1; ay <= gy + 1; ay++) {
        const arr = this.cache.spatial.get(`${ax},${ay}`)
        if (!arr) continue
        for (const idx of arr) {
          if (seen.has(idx)) continue
          seen.add(idx)
          const p = this.cache.patchList[idx]
          if (p.kind === 'source') continue
          if (pointInRing([wx, wy], p.ring)) return { kind: 'patch', id: p.id, sx, sy }
          // 边界附近也算
          let md = Infinity
          for (let i = 0; i < p.ring.length; i++) {
            const a = p.ring[i]; const b = p.ring[(i + 1) % p.ring.length]
            md = Math.min(md, distToSegment([wx, wy], a, b))
          }
          if (md < tol && (!best || md < best.d)) best = { id: p.id, d: md }
        }
      }
    }
    if (best) return { kind: 'patch', id: best.id, sx, sy }
    // 廊道
    if (store.layers.corridors) {
      for (const c of this.scene.corridors) {
        if (distToPolyline([wx, wy], c.path) < 6 / this.cam.k) return { kind: 'corridor', id: c.id, sx, sy }
      }
    }
    // 保护地边界 / 道路
    for (const pa of this.scene.protectedAreas) {
      if (pointInRing([wx, wy], pa.ring)) return { kind: 'pa', id: pa.id, sx, sy }
    }
    for (const rd of this.scene.roads) {
      if (distToPolyline([wx, wy], rd.ring) < 5 / this.cam.k) return { kind: 'road', id: rd.id, sx, sy }
    }
    return null
  }

  describeHit(hit: HitResult): HoverInfo | null {
    if (hit.kind === 'patch' && hit.id) {
      const p = this.scene.patches.find((q) => q.id === hit.id)
      if (p) return { x: hit.sx, y: hit.sy, title: p.name, sub: `${p.id} · ${p.kind === 'source' ? '源斑块' : '一般斑块'} · ${this.habitatName(p.habitat)}` }
    }
    if (hit.kind === 'species' && hit.id) {
      const s = this.scene.species.find((q) => q.id === hit.id)
      if (s) return { x: hit.sx, y: hit.sy, title: s.species, sub: `${s.latin} · 物种点位` }
    }
    if (hit.kind === 'pinch' && hit.id) {
      const p = this.scene.pinches.find((q) => q.id === hit.id)
      if (p) return { x: hit.sx, y: hit.sy, title: p.name, sub: p.note }
    }
    if (hit.kind === 'stone' && hit.id) {
      const s = this.scene.stones.find((q) => q.id === hit.id)
      if (s) return { x: hit.sx, y: hit.sy, title: s.name, sub: s.note }
    }
    if (hit.kind === 'corridor' && hit.id) {
      const c = this.scene.corridors.find((q) => q.id === hit.id)
      if (c) return { x: hit.sx, y: hit.sy, title: c.name, sub: `${c.fromName} → ${c.toName} · ${c.lengthKm.toFixed(1)} km` }
    }
    if (hit.kind === 'cluster' && hit.cluster) {
      return { x: hit.sx, y: hit.sy, title: `聚合点 ${hit.cluster.items.length} 个`, sub: '点击放大并散开查看' }
    }
    if (hit.kind === 'pa' && hit.id) {
      const pa = this.scene.protectedAreas.find((q) => q.id === hit.id)
      if (pa) return { x: hit.sx, y: hit.sy, title: `${pa.id} ${pa.name}`, sub: `${pa.level} · ${pa.type}` }
    }
    if (hit.kind === 'road' && hit.id) {
      const r = this.scene.roads.find((q) => q.id === hit.id)
      if (r) return { x: hit.sx, y: hit.sy, title: r.name, sub: r.cls === 'highway_new' && this.getVersion() === 'A' ? '规划线位（干扰前无阻隔）' : '道路阻力干扰层' }
    }
    return null
  }

  private habitatName(k: HabitatKey) {
    return this.scene.habitatDefs.find((d) => d.key === k)?.name ?? k
  }

  // ------------------------------------------------------------ 主帧
  private frame(t: number) {
    if (this.destroyed) return
    this.time = t
    if (this.anim) {
      const a = this.anim
      const p = clamp((t - a.t0) / a.dur, 0, 1)
      const e = easeInOut(p)
      this.cam = {
        k: a.from.k + (a.to.k - a.from.k) * e,
        cx: a.from.cx + (a.to.cx - a.from.cx) * e,
        cy: a.from.cy + (a.to.cy - a.from.cy) * e
      }
      this.emitCamera()
      if (p >= 1) { this.anim = null; this.dirty = true }
    }
    const pulse = this.needsPulse()
    if (this.dirty || this.anim || pulse) {
      this.draw(t)
      this.dirty = false
    }
  }

  private needsPulse() {
    return store.scenario || activePinchIds().size > 0 || activeCorridorIds().size > 0 || !!store.selectedStoneId
  }

  /** 供导出离屏渲染使用 */
  drawOnce(t = performance.now()) {
    this.ensureBand()
    this.draw(t)
  }

  // ------------------------------------------------------------ 绘制
  private draw(t: number) {
    const ctx = this.ctx
    const { W, H, dpr, cam } = this
    this.ensureBand()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, W, H)

    ctx.save()
    ctx.translate(W / 2, H / 2)
    ctx.scale(cam.k, -cam.k)
    ctx.translate(-cam.cx, -cam.cy)

    const px = (screenPx: number) => screenPx / cam.k // 屏幕像素 → 世界单位线宽

    // 经纬网
    if (store.layers.band) {
      ctx.strokeStyle = 'rgba(15,40,30,0.055)'
      ctx.lineWidth = px(1)
      ctx.beginPath()
      for (let x = 0; x <= 120; x += 10) { ctx.moveTo(x, 0); ctx.lineTo(x, 90) }
      for (let y = 0; y <= 90; y += 10) { ctx.moveTo(0, y); ctx.lineTo(120, y) }
      ctx.stroke()
    }

    // ① 七级阻力色带（最底层）
    if (store.layers.band) {
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = CLASS_COLORS[i]
        ctx.globalAlpha = 0.92
        ctx.fill(this.cache.band[i])
      }
      ctx.globalAlpha = 1
    }

    // ② 河流（色带之上、斑块之下也可；此处放在斑块前保证水系连续）
    if (store.layers.rivers) {
      for (const r of this.cache.rivers) {
        const main = r.id === 'RV-01'
        const w = main ? 7 : 4
        ctx.lineJoin = 'round'; ctx.lineCap = 'round'
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = px(w + 2.4)
        ctx.stroke(r.path)
        ctx.strokeStyle = main ? '#3f8fd2' : '#6aa9dd'
        ctx.lineWidth = px(w)
        ctx.stroke(r.path)
      }
    }

    // ③ 斑块填充（压在色带上，半透明保留色带）
    if (store.layers.patchFill) {
      for (const def of this.scene.habitatDefs) {
        const gp = this.cache.genFill[def.key]
        if (gp) { ctx.fillStyle = def.color; ctx.globalAlpha = 0.42; ctx.fill(gp) }
        const sp = this.cache.srcFill[def.key]
        if (sp) { ctx.fillStyle = def.color; ctx.globalAlpha = 0.82; ctx.fill(sp) }
      }
      ctx.globalAlpha = 1
    }

    // ④ 斑块轮廓（缩放保持屏幕恒定线宽，轮廓清晰）
    if (store.layers.patchOutline) {
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgba(20,42,32,0.34)'
      ctx.lineWidth = px(0.8)
      ctx.stroke(this.cache.outlineGeneral)
      ctx.strokeStyle = 'rgba(12,38,26,0.9)'
      ctx.lineWidth = px(1.5)
      ctx.stroke(this.cache.outlineSource)
    }

    // ⑤ 保护地边界（压住色带与斑块）
    if (store.layers.paBoundary) {
      for (const item of this.cache.pa) {
        ctx.lineJoin = 'round'
        ctx.fillStyle = 'rgba(22,94,63,0.05)'
        ctx.fill(item.path)
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'
        ctx.lineWidth = px(5)
        ctx.stroke(item.path)
        ctx.strokeStyle = '#17603f'
        ctx.lineWidth = px(2.4)
        ctx.stroke(item.path)
      }
    }

    // ⑥ 道路
    if (store.layers.roads) this.drawRoads(ctx, px, t)

    // ⑦ 廊道
    if (store.layers.corridors) this.drawCorridors(ctx, px, t)

    ctx.restore()

    // ⑧ 屏幕空间：夹点 / 踏脚石 / 物种聚类
    this.drawPinches(ctx, t)
    if (store.layers.stones) this.drawStones(ctx, t)
    if (store.layers.species || store.layers.clusters) this.drawMarkersAndClusters(ctx, t)

    // ⑨ 选中 / 悬停斑块高亮（世界环 + 屏幕恒定线宽）
    this.drawPatchHighlight(ctx, px, t)

    // ⑩ 标签避让
    if (store.layers.labels) this.drawLabels(ctx, t)

    // ⑪ 比例尺 + 指北针
    this.drawScaleBar(ctx)
    this.drawNorthArrow(ctx)
  }

  private drawRoads(ctx: CanvasRenderingContext2D, px: (n: number) => number, t: number) {
    const ver = this.getVersion()
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'
    for (const item of this.cache.roads) {
      const rd = item.road
      if (rd.id === 'RD-G321' && ver === 'A') {
        // 干扰前：新建省道仅为规划线位（虚线琥珀色，无阻力效应）
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'
        ctx.lineWidth = px(4.5)
        ctx.setLineDash([px(9), px(6)])
        ctx.stroke(item.path)
        ctx.strokeStyle = '#d97706'
        ctx.lineWidth = px(2.2)
        ctx.stroke(item.path)
        ctx.setLineDash([])
        continue
      }
      const w = rd.widthPx
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = px(w + 2.6)
      ctx.stroke(item.path)
      if (rd.cls === 'highway_new') {
        ctx.strokeStyle = '#3f3f46'
        ctx.lineWidth = px(w + 1.4)
        ctx.stroke(item.path)
        ctx.strokeStyle = '#e7e5e4'
        ctx.lineWidth = px(w - 1.2)
        ctx.stroke(item.path)
        ctx.strokeStyle = '#facc15'
        ctx.lineWidth = px(1.1)
        ctx.setLineDash([px(7), px(5)])
        ctx.lineDashOffset = -(t * 0.02) / this.cam.k
        ctx.stroke(item.path)
        ctx.setLineDash([])
        ctx.lineDashOffset = 0
      } else if (rd.cls === 'provincial') {
        ctx.strokeStyle = '#52525b'
        ctx.lineWidth = px(w)
        ctx.stroke(item.path)
        ctx.strokeStyle = '#f4f4f5'
        ctx.lineWidth = px(1)
        ctx.setLineDash([px(6), px(5)])
        ctx.stroke(item.path)
        ctx.setLineDash([])
      } else {
        ctx.strokeStyle = rd.cls === 'county' ? '#6b7280' : '#8a8f98'
        ctx.lineWidth = px(w)
        ctx.stroke(item.path)
      }
    }
  }

  private drawCorridors(ctx: CanvasRenderingContext2D, px: (n: number) => number, t: number) {
    const active = activeCorridorIds()
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'
    for (const item of this.cache.corridors) {
      const c = item.c
      const isActive = active.has(c.id)
      const baseW = c.key ? 3.2 : 2.3
      const w = isActive ? 4.2 : baseW
      // 白色 casing
      ctx.strokeStyle = 'rgba(255,255,255,0.92)'
      ctx.lineWidth = px(w + 2.8)
      ctx.stroke(item.path)
      if (isActive) {
        ctx.save()
        ctx.shadowColor = 'rgba(255,45,107,0.8)'
        ctx.shadowBlur = 12
        ctx.strokeStyle = '#ff2d6b'
        ctx.lineWidth = px(w)
        ctx.stroke(item.path)
        ctx.restore()
        // 流动蚂蚁线
        ctx.strokeStyle = 'rgba(255,255,255,0.95)'
        ctx.lineWidth = px(1.6)
        ctx.setLineDash([px(9), px(7)])
        ctx.lineDashOffset = -(t * 0.05) / this.cam.k
        ctx.stroke(item.path)
        ctx.setLineDash([])
        ctx.lineDashOffset = 0
      } else {
        ctx.strokeStyle = c.key ? '#f59e0b' : '#2f6fed'
        ctx.lineWidth = px(w)
        ctx.stroke(item.path)
        if (c.key) {
          ctx.strokeStyle = 'rgba(255,255,255,0.7)'
          ctx.lineWidth = px(1)
          ctx.setLineDash([px(6), px(6)])
          ctx.stroke(item.path)
          ctx.setLineDash([])
        }
      }
    }
  }

  private drawPinches(ctx: CanvasRenderingContext2D, t: number) {
    const active = activePinchIds()
    for (const pp of this.scene.pinches) {
      const [sx, sy] = this.project(pp.x, pp.y)
      if (sx < -30 || sy < -30 || sx > this.W + 30 || sy > this.H + 30) continue
      const isActive = active.has(pp.id) || store.selectedPinchId === pp.id
      const cut = !!pp.cut
      const pulse = cut && (store.scenario || isActive)
      const r = cut ? 8 : 6
      if (pulse) {
        const pr = r + 6 + (Math.sin(t / 280) + 1) * 5
        ctx.beginPath()
        ctx.arc(sx, sy, pr, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(220,38,38,${0.55 - (pr - r - 6) / 14})`
        ctx.lineWidth = 2
        ctx.stroke()
      }
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(Math.PI / 4)
      ctx.beginPath()
      ctx.rect(-r / 2, -r / 2, r, r)
      ctx.fillStyle = cut ? '#dc2626' : pp.severity === 'mid' ? '#f59e0b' : '#fbbf24'
      ctx.fill()
      ctx.lineWidth = 1.6
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()
      ctx.restore()
      if (isActive || cut) {
        ctx.beginPath()
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2)
        ctx.fillStyle = '#fff'
        ctx.fill()
      }
    }
  }

  private drawStones(ctx: CanvasRenderingContext2D, t: number) {
    const highlight = store.scenario || !!store.selectedStoneId
    for (const st of this.scene.stones) {
      const [sx, sy] = this.project(st.x, st.y)
      if (sx < -30 || sy < -30 || sx > this.W + 30 || sy > this.H + 30) continue
      if (highlight) {
        const pr = 12 + (Math.sin(t / 300) + 1) * 3
        ctx.beginPath(); ctx.arc(sx, sy, pr, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(13,148,136,0.5)'; ctx.lineWidth = 2; ctx.stroke()
      }
      ctx.save()
      ctx.translate(sx, sy); ctx.rotate(Math.PI / 4)
      const r = 7
      ctx.beginPath(); ctx.rect(-r / 2, -r / 2, r, r)
      ctx.fillStyle = '#0d9488'; ctx.fill()
      ctx.lineWidth = 1.8; ctx.strokeStyle = '#fff'; ctx.stroke()
      ctx.restore()
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(sx - 3, sy); ctx.lineTo(sx + 3, sy)
      ctx.moveTo(sx, sy - 3); ctx.lineTo(sx, sy + 3)
      ctx.stroke()
    }
  }

  private drawMarkersAndClusters(ctx: CanvasRenderingContext2D, t: number) {
    const clusters = this.computeClusters()
    this.cache.markerItems = []
    // 先画非聚合的单点
    for (const c of clusters) {
      const cs = c as any
      if (c.items.length > 1) {
        const sx = cs._sx as number; const sy = cs._sy as number
        const ck = cs._ck as string
        // 规范聚合徽章：斑块名簇=林绿，物种/混合簇=墨色，白色描边与计数
        const fill = ck === 'patch' ? '#166534' : '#1f2937'
        ctx.save()
        ctx.shadowColor = 'rgba(10,30,20,0.35)'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 2
        ctx.beginPath(); ctx.arc(sx, sy, c.radius, 0, Math.PI * 2)
        ctx.fillStyle = fill; ctx.fill()
        ctx.restore()
        ctx.beginPath(); ctx.arc(sx, sy, c.radius, 0, Math.PI * 2)
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.stroke()
        ctx.fillStyle = '#ffffff'
        ctx.font = `700 ${Math.max(10, c.radius * 0.92)}px ${FONT}`
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(String(c.items.length), sx, sy + 0.5)
      } else {
        const it = c.items[0]
        if (it.kind === 'species' && store.layers.species) {
          const [sx, sy] = this.project(it.x, it.y)
          const sp = this.scene.species.find((s) => s.id === it.id)
          const color = sp ? { bird: '#e85d75', mammal: '#8d6e63', amphibian: '#26a69a', plant: '#2e7d32' }[sp.group] : '#e85d75'
          const selected = store.selectedSpeciesId === it.id
          ctx.beginPath(); ctx.arc(sx, sy, selected ? 5.5 : 3.4, 0, Math.PI * 2)
          ctx.fillStyle = color; ctx.fill()
          ctx.lineWidth = 1.4; ctx.strokeStyle = '#fff'; ctx.stroke()
          if (selected) {
            ctx.beginPath(); ctx.arc(sx, sy, 9 + Math.sin(t / 200) * 1.5, 0, Math.PI * 2)
            ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke()
          }
        }
      }
    }
  }

  private drawPatchHighlight(ctx: CanvasRenderingContext2D, px: (n: number) => number, t: number) {
    const drawRing = (id: string | null, color: string, widthPx: number, glow: boolean) => {
      if (!id) return
      const p = this.scene.patches.find((q) => q.id === id)
      if (!p) return
      const path = ringPath(p.ring)
      ctx.save()
      ctx.translate(this.W / 2, this.H / 2)
      ctx.scale(this.cam.k, -this.cam.k)
      ctx.translate(-this.cam.cx, -this.cam.cy)
      ctx.lineJoin = 'round'
      if (glow) {
        ctx.strokeStyle = 'rgba(255,255,255,0.95)'
        ctx.lineWidth = px(widthPx + 3.5)
        ctx.stroke(path)
        ctx.shadowColor = color; ctx.shadowBlur = 14
      }
      ctx.strokeStyle = color
      ctx.lineWidth = px(widthPx)
      ctx.stroke(path)
      ctx.restore()
    }
    // 悬停
    if (this.hover?.kind === 'patch' && this.hover.id !== store.selectedPatchId) {
      drawRing(this.hover.id, '#ffffff', 1.8, false)
    }
    // 选中（呼吸）
    if (store.selectedPatchId) {
      const pulseW = 2.6 + (Math.sin(t / 260) + 1) * 0.5
      drawRing(store.selectedPatchId, '#ffb020', pulseW, true)
    }
  }

  // ------------------------------------------------------------ 标签避让
  private drawLabels(ctx: CanvasRenderingContext2D, _t: number) {
    interface Cand { x: number; y: number; text: string; priority: number; size: number; badge?: string; color?: string; force?: boolean }
    const cands: Cand[] = []
    // 保护地编号 + 名称
    const kZoom = this.cam.k
    for (const pa of this.scene.protectedAreas) {
      const [sx, sy] = this.project(pa.label[0], pa.label[1])
      cands.push({ x: sx, y: sy, text: kZoom > 16 ? pa.name : '', badge: pa.id, priority: 100, size: 11.5, force: true })
    }
    // 源斑块名称
    for (const p of this.scene.sourcePatches) {
      const [sx, sy] = this.project(p.cx, p.cy)
      cands.push({ x: sx, y: sy, text: p.name.replace('源斑块', ''), priority: 92, size: 12 })
    }
    // 重点一般斑块名称（较高缩放才参与）
    if (kZoom >= 15) {
      for (const p of this.scene.patches) {
        if (!p.notable || p.kind === 'source') continue
        const [sx, sy] = this.project(p.cx, p.cy)
        cands.push({ x: sx, y: sy, text: p.name, priority: 55, size: 10.5 })
      }
    }
    // 廊道名
    const activeC = activeCorridorIds()
    for (const c of this.scene.corridors) {
      if (!activeC.has(c.id) && kZoom < 22) continue
      const mid = c.path[Math.floor(c.path.length / 2)]
      const [sx, sy] = this.project(mid[0], mid[1])
      cands.push({ x: sx, y: sy, text: c.name, priority: activeC.has(c.id) ? 96 : 68, size: 11, color: activeC.has(c.id) ? '#e11d48' : '#1d4ed8' })
    }
    // 夹点 / 踏脚石名
    const activeP = activePinchIds()
    for (const pp of this.scene.pinches) {
      if (!activeP.has(pp.id) && !pp.cut) continue
      const [sx, sy] = this.project(pp.x, pp.y)
      cands.push({ x: sx, y: sy - 16, text: pp.name.length > 16 ? pp.name.slice(0, 15) + '…' : pp.name, priority: 97, size: 11, color: '#b91c1c', force: pp.cut })
    }
    if (store.layers.stones) {
      for (const st of this.scene.stones) {
        if (!store.scenario && store.selectedStoneId !== st.id && kZoom < 40) continue
        const [sx, sy] = this.project(st.x, st.y)
        cands.push({ x: sx, y: sy - 16, text: st.name.replace('踏脚石 ', ''), priority: 90, size: 10.5, color: '#0f766e', force: store.scenario })
      }
    }
    if (store.selectedSpeciesId) {
      const s = this.scene.species.find((q) => q.id === store.selectedSpeciesId)
      if (s) {
        const [sx, sy] = this.project(s.x, s.y)
        cands.push({ x: sx, y: sy - 14, text: s.species, priority: 99, size: 12, force: true })
      }
    }

    // 贪心碰撞布局（屏外锚点直接丢弃，避免边缘“幽灵标签”）
    const visibleCands = cands.filter((c) => c.x > -90 && c.y > -70 && c.x < this.W + 90 && c.y < this.H + 70)
    const occupied: Array<{ x: number; y: number; w: number; h: number }> = []
    visibleCands.sort((a, b) => b.priority - a.priority)
    ctx.textBaseline = 'middle'
    for (const c of visibleCands) {
      ctx.font = `${c.priority >= 90 ? 700 : 500} ${c.size}px ${FONT}`
      const tw = ctx.measureText(c.text || c.badge || '').width
      const badgeW = c.badge ? ctx.measureText(c.badge).width + 12 : 0
      const w = Math.max(tw, badgeW) + (c.text ? 8 : 0)
      const h = c.size + 7
      const offsets: Pt[] = c.force
        ? [[0, 0], [0, -15], [0, 15], [12, 0], [-12, 0]]
        : [[0, -12], [0, 13], [11, 0], [-11, 0], [0, 0], [10, -12], [-10, -12], [10, 12], [-10, 12]]
      let placed: { x: number; y: number } | null = null
      for (const [ox, oy] of offsets) {
        const cxp = c.x + ox
        const cyp = c.y + oy
        const rect = { x: cxp - w / 2 - 2, y: cyp - h / 2 - 2, w: w + 4, h: h + 4 }
        if (rect.x < 2 || rect.y < 2 || rect.x + rect.w > this.W - 2 || rect.y + rect.h > this.H - 2) continue
        const collide = occupied.some((o) => !(rect.x + rect.w < o.x || rect.x > o.x + o.w || rect.y + rect.h < o.y || rect.y > o.y + o.h))
        if (!collide) { placed = { x: cxp, y: cyp }; occupied.push(rect); break }
      }
      if (!placed) {
        if (!c.force) continue
        placed = { x: clamp(c.x, w / 2 + 4, this.W - w / 2 - 4), y: clamp(c.y, h / 2 + 4, this.H - h / 2 - 4) }
        occupied.push({ x: placed.x - w / 2, y: placed.y - h / 2, w, h })
      }
      // 绘制
      if (c.badge) {
        const bw = ctx.measureText(c.badge).width + 12
        const bh = 17
        this.roundRect(ctx, placed.x - bw / 2, placed.y - bh / 2, bw, bh, 4)
        ctx.fillStyle = '#14532d'; ctx.fill()
        ctx.fillStyle = '#fff'; ctx.font = `700 10.5px ${FONT}`; ctx.textAlign = 'center'
        ctx.fillText(c.badge, placed.x, placed.y + 0.5)
        if (c.text) {
          ctx.font = `600 ${c.size}px ${FONT}`
          this.haloText(ctx, c.text, placed.x, placed.y + 15 + c.size / 2, c.color || '#14352a')
        }
      } else if (c.text) {
        this.haloText(ctx, c.text, placed.x, placed.y, c.color || '#1f2d28')
      }
    }
    ctx.textAlign = 'left'
  }

  private haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
    ctx.textAlign = 'center'
    ctx.lineWidth = 3.2
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.lineJoin = 'round'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  private drawScaleBar(ctx: CanvasRenderingContext2D) {
    const candidates = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50]
    let pick = candidates[0]
    for (const c of candidates) {
      if (c * this.cam.k <= 150) pick = c
    }
    const lenPx = pick * this.cam.k
    const y = this.H - 22
    const x = this.W - 18 - lenPx // 右对齐，避开左下读数
    ctx.save()
    ctx.font = `600 10.5px ${FONT}`
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = 'rgba(255,255,255,0.88)'
    this.roundRect(ctx, x - 8, y - 16, lenPx + 26, 26, 5); ctx.fill()
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(x, y); ctx.lineTo(x + lenPx, y)
    ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4)
    ctx.moveTo(x + lenPx, y - 4); ctx.lineTo(x + lenPx, y + 4)
    ctx.stroke()
    ctx.fillStyle = '#1f2937'
    ctx.fillText(`${pick} km`, x + lenPx / 2, y - 6)
    ctx.restore()
  }

  private drawNorthArrow(ctx: CanvasRenderingContext2D) {
    const x = this.W - 30; const y = 40
    ctx.save()
    ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill()
    ctx.strokeStyle = 'rgba(31,41,55,0.4)'; ctx.lineWidth = 1; ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x, y - 9); ctx.lineTo(x + 5, y + 7); ctx.lineTo(x, y + 3); ctx.lineTo(x - 5, y + 7)
    ctx.closePath()
    ctx.fillStyle = '#14532d'; ctx.fill()
    ctx.font = `700 10px ${FONT}`; ctx.textAlign = 'center'
    ctx.fillStyle = '#14532d'; ctx.fillText('N', x, y - 19)
    ctx.restore()
  }
}

/** 离屏把场景绘制到任意 canvas（汇报导出用） */
export function renderSceneToCanvas(
  canvas: HTMLCanvasElement, scene: SceneData, version: 'A' | 'B',
  cam: Camera, w: number, h: number, opts: { scenario?: boolean } = {}
) {
  const r = new MapRenderer(canvas, scene, 'export', () => version)
  r.W = w; r.H = h
  r.canvas.width = w; r.canvas.height = h
  r.dpr = 1
  r.cam = { ...cam }
  // 导出时强制情景高亮由 store 状态决定；这里临时不修改全局 store
  r.drawOnce(1200)
  r.destroy()
}
