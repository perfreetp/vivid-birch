// 确定性随机、噪声与几何工具（全部无外部依赖，保证每次构建数据一致）

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Rng = () => number

/** 二维值噪声 + 分形叠加，返回 0..1 */
export class ValueNoise {
  private perm: Float32Array
  constructor(seed: number) {
    const rnd = mulberry32(seed)
    const size = 256
    const p = new Float32Array(size * 2)
    for (let i = 0; i < size * 2; i++) p[i] = rnd()
    this.perm = p
  }
  private hash(ix: number, iy: number) {
    const p = this.perm
    const h = p[((ix * 73856093) ^ (iy * 19349663)) & 511]
    return h
  }
  noise(x: number, y: number) {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const v00 = this.hash(x0, y0)
    const v10 = this.hash(x0 + 1, y0)
    const v01 = this.hash(x0, y0 + 1)
    const v11 = this.hash(x0 + 1, y0 + 1)
    const a = v00 + (v10 - v00) * sx
    const b = v01 + (v11 - v01) * sx
    return a + (b - a) * sy
  }
  fbm(x: number, y: number, oct = 4) {
    let v = 0
    let amp = 0.5
    let freq = 1
    let norm = 0
    for (let i = 0; i < oct; i++) {
      v += this.noise(x * freq, y * freq) * amp
      norm += amp
      amp *= 0.5
      freq *= 2.03
    }
    return v / norm
  }
}

export type Pt = [number, number]

export function dist(a: Pt, b: Pt) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

/** 点到线段距离 */
export function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy || 1e-9
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = a[0] + t * dx
  const cy = a[1] + t * dy
  return Math.hypot(p[0] - cx, p[1] - cy)
}

/** 点到折线的最短距离 */
export function distToPolyline(p: Pt, line: Pt[]) {
  let m = Infinity
  for (let i = 0; i < line.length - 1; i++) {
    const d = distToSegment(p, line[i], line[i + 1])
    if (d < m) m = d
  }
  return m
}

/** 射线法点在多边形内 */
export function pointInRing(p: Pt, ring: Pt[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    const intersect =
      yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi || 1e-9) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 多边形面积（km²，鞋带公式） */
export function ringArea(ring: Pt[]) {
  let s = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += (ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1])
  }
  return Math.abs(s / 2)
}

/** 多边形质心（面积加权，近似用顶点均值+） */
export function ringCentroid(ring: Pt[]): Pt {
  let x = 0
  let y = 0
  for (const p of ring) {
    x += p[0]
    y += p[1]
  }
  return [x / ring.length, y / ring.length]
}

/** Catmull-Rom 样条平滑折线，返回更密的点列 */
export function smoothPath(points: Pt[], segmentsPerSpan = 8, tension = 0.5): Pt[] {
  if (points.length < 3) return points.slice()
  const out: Pt[] = []
  const p = [points[0], ...points, points[points.length - 1]]
  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i - 1]
    const p1 = p[i]
    const p2 = p[i + 1]
    const p3 = p[i + 2]
    for (let s = 0; s < segmentsPerSpan; s++) {
      const t = s / segmentsPerSpan
      const t2 = t * t
      const t3 = t2 * t
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * tension * 2 * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * tension * 2 * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      out.push([x, y])
    }
  }
  out.push(points[points.length - 1])
  return out
}

/** 折线长度 km */
export function pathLength(path: Pt[]) {
  let l = 0
  for (let i = 0; i < path.length - 1; i++) l += dist(path[i], path[i + 1])
  return l
}

/** 折线上按比例取点（0..1）及切角 */
export function pointOnPath(path: Pt[], ratio: number): { p: Pt; angle: number } {
  const total = pathLength(path)
  let target = total * Math.max(0, Math.min(1, ratio))
  for (let i = 0; i < path.length - 1; i++) {
    const seg = dist(path[i], path[i + 1])
    if (target <= seg || i === path.length - 2) {
      const t = seg > 0 ? target / seg : 0
      const p: Pt = [
        path[i][0] + (path[i + 0] ? 0 : 0) + (path[i + 1][0] - path[i][0]) * t,
        path[i][1] + (path[i + 1][1] - path[i][1]) * t
      ]
      const angle = Math.atan2(path[i + 1][1] - path[i][1], path[i + 1][0] - path[i][0])
      return { p, angle }
    }
    target -= seg
  }
  return { p: path[path.length - 1], angle: 0 }
}

/** 两条线段交点（若有） */
export function segmentIntersection(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0]
  const ry = b[1] - a[1]
  const sx = d[0] - c[0]
  const sy = d[1] - c[1]
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-9) return null
  const qpx = c[0] - a[0]
  const qpy = c[1] - a[1]
  const t = (qpx * sy - qpy * sx) / denom
  const u = (qpx * ry - qpy * rx) / denom
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return [a[0] + t * rx, a[1] + t * ry]
  }
  return null
}

/** 折线与折线的所有交点 */
export function polylineIntersections(lineA: Pt[], lineB: Pt[]): Pt[] {
  const hits: Pt[] = []
  for (let i = 0; i < lineA.length - 1; i++) {
    for (let j = 0; j < lineB.length - 1; j++) {
      const h = segmentIntersection(lineA[i], lineA[i + 1], lineB[j], lineB[j + 1])
      if (h) hits.push(h)
    }
  }
  return hits
}

/** 简易二叉堆（A* 用） */
class MinHeap {
  private keys: number[] = []
  private vals: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, val: number) {
    this.keys.push(key)
    this.vals.push(val)
    let i = this.keys.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= this.keys[i]) break
      this.swap(i, p)
      i = p
    }
  }
  pop(): number {
    const top = this.vals[0]
    const lk = this.keys.pop()!
    const lv = this.vals.pop()!
    if (this.keys.length > 0) {
      this.keys[0] = lk
      this.vals[0] = lv
      let i = 0
      const n = this.keys.length
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < n && this.keys[l] < this.keys[m]) m = l
        if (r < n && this.keys[r] < this.keys[m]) m = r
        if (m === i) break
        this.swap(i, m)
        i = m
      }
    }
    return top
  }
  private swap(i: number, j: number) {
    ;[this.keys[i], this.keys[j]] = [this.keys[j], this.keys[i]]
    ;[this.vals[i], this.vals[j]] = [this.vals[j], this.vals[i]]
  }
}

/**
 * 网格 A* 最小成本路径。
 * grid: 行优先 Float32，值为该格阻力成本；gw/gh 网格数；坐标格中心对应世界坐标。
 * 返回世界坐标点列（含起终点），失败返回 null。
 */
export function astarPath(
  grid: Float32Array,
  gw: number,
  gh: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  worldW: number,
  worldH: number
): Pt[] | null {
  const cw = worldW / gw
  const ch = worldH / gh
  const toCell = (x: number, y: number): [number, number] => [
    Math.max(0, Math.min(gw - 1, Math.floor(x / cw))),
    Math.max(0, Math.min(gh - 1, Math.floor(y / ch)))
  ]
  const [sx, sy] = toCell(x0, y0)
  const [tx, ty] = toCell(x1, y1)
  const N = gw * gh
  const gScore = new Float32Array(N).fill(Infinity)
  const came = new Int32Array(N).fill(-1)
  const closed = new Uint8Array(N)
  const heap = new MinHeap()
  const idx = (x: number, y: number) => y * gw + x
  const start = idx(sx, sy)
  const target = idx(tx, ty)
  gScore[start] = 0
  const h = (x: number, y: number) => Math.hypot(x - tx, y - ty) * Math.min(cw, ch) * 0.9
  heap.push(h(sx, sy), start)
  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414]
  ]
  let guard = 0
  while (heap.size > 0) {
    const cur = heap.pop()
    if (cur === target) break
    if (closed[cur]) continue
    closed[cur] = 1
    if (++guard > 400000) break
    const cx = cur % gw
    const cy = (cur / gw) | 0
    for (const [dx, dy, dc] of dirs) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
      const ni = idx(nx, ny)
      if (closed[ni]) continue
      // 成本 = 目标格阻力（0-100）映射到每格代价 + 基础距离
      const cost = (grid[ni] / 100) * 6 * dc + dc * 0.35
      const ng = gScore[cur] + cost
      if (ng < gScore[ni]) {
        gScore[ni] = ng
        came[ni] = cur
        heap.push(ng + h(nx, ny) * 0.5, ni)
      }
    }
  }
  if (came[target] === -1 && target !== start) return null
  // 回溯格中心路径
  const cells: Pt[] = []
  let cur = target
  let safety = 0
  while (cur !== -1 && safety++ < N) {
    const cx = cur % gw
    const cy = (cur / gw) | 0
    cells.push([(cx + 0.5) * cw, (cy + 0.5) * ch])
    if (cur === start) break
    cur = came[cur]
  }
  cells.reverse()
  // 用真实起终点替换首尾
  if (cells.length) {
    cells[0] = [x0, y0]
    cells[cells.length - 1] = [x1, y1]
  }
  return cells.length >= 2 ? cells : null
}

/** 限制数值范围 */
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** 简单格式化面积 */
export function fmtArea(km2: number) {
  if (km2 >= 100) return `${km2.toFixed(0)} km²`
  if (km2 >= 1) return `${km2.toFixed(1)} km²`
  return `${(km2 * 100).toFixed(0)} 公顷`
}
