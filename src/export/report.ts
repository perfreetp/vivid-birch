// 汇报版式成果导出：把地图、七级图例、统计、廊道夹点清单与施工建议排版为一张高清 PNG
import { store, getView } from '../state/store'
import { CLASS_COLORS, CLASS_NAMES } from '../types'
import { renderSceneToCanvas } from '../map/renderer'

const FONT = '"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif'
const W = 1920

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = '#1f2d28', weight: number | string = 400, align: CanvasTextAlign = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(s, x, y)
  ctx.textAlign = 'left'
}

function wrapText(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, maxW: number, size: number, lineH: number, color = '#42524a', weight: number | string = 400): number {
  ctx.font = `${weight} ${size}px ${FONT}`
  let line = ''
  let yy = y
  for (const ch of s) {
    if (ctx.measureText(line + ch).width > maxW && line) {
      ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${FONT}`
      ctx.fillText(line, x, yy)
      line = ch; yy += lineH
    } else line += ch
  }
  if (line) { ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillText(line, x, yy); yy += lineH }
  return yy
}

function classCounts(version: 'A' | 'B') {
  const grid = store.scene!.versions[version].grid
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    let ci = 6
    for (let k = 0; k < store.thresholds.length; k++) if (v < store.thresholds[k]) { ci = k; break }
    counts[ci]++
  }
  return counts
}

function drawHeader(ctx: CanvasRenderingContext2D, subtitle: string) {
  const g = ctx.createLinearGradient(0, 0, W, 0)
  g.addColorStop(0, '#0f3d2b')
  g.addColorStop(0.6, '#14532d')
  g.addColorStop(1, '#1d6b46')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, 118)
  // 装饰线
  ctx.fillStyle = '#d97706'
  ctx.fillRect(0, 118, W, 4)
  text(ctx, '青岚流域生态廊道规划 · 斑块与廊道布局图', 44, 58, 34, '#ffffff', 800)
  text(ctx, subtitle, 46, 92, 17, 'rgba(255,255,255,0.86)', 400)
  text(ctx, '编制：青岚流域生态保护规划项目组', W - 44, 52, 15, 'rgba(255,255,255,0.92)', 600, 'right')
  text(ctx, `图号 EC-2026-01 · 2026-12 · 成果版本 ${store.scenario || store.mode === 'split' ? 'V2.0 道路干扰情景' : 'V1.2'}`, W - 44, 80, 14, 'rgba(255,255,255,0.75)', 400, 'right')
}

function drawFooter(ctx: CanvasRenderingContext2D, Hh = 1400) {
  ctx.fillStyle = '#f1f5f2'
  ctx.fillRect(0, Hh - 58, W, 58)
  ctx.strokeStyle = '#d7dee9'; ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, Hh - 58); ctx.lineTo(W, Hh - 58); ctx.stroke()
  text(ctx, '本图由「生态廊道规划斑块与阻力面全景查看工具」导出 · 供评审专家评审与施工设计单位设计使用', 44, Hh - 24, 14, '#5b6b62')
  text(ctx, '坐标框架：规划区局部公里网格（120 km × 90 km） · 阻力七级分级阈值：' + store.thresholds.join(' / '), W - 44, Hh - 24, 14, '#5b6b62', 400, 'right')
}

function drawLegendCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, version: 'A' | 'B', title = '阻力七级分级图例') {
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, x, y, w, h, 12); ctx.fill()
  ctx.strokeStyle = '#e2e8e4'; ctx.lineWidth = 1.5; roundRect(ctx, x, y, w, h, 12); ctx.stroke()
  text(ctx, title, x + 18, y + 34, 18, '#123524', 800)
  const counts = classCounts(version)
  const total = counts.reduce((a, b) => a + b, 0)
  const rowH = Math.min(52, (h - 80) / 7)
  for (let i = 0; i < 7; i++) {
    const ry = y + 52 + i * rowH
    ctx.fillStyle = CLASS_COLORS[i]
    roundRect(ctx, x + 18, ry, 34, 22, 5); ctx.fill()
    const lo = i === 0 ? 0 : store.thresholds[i - 1]
    const hi = i === 6 ? 100 : store.thresholds[i]
    text(ctx, `${CLASS_NAMES[i]}（${lo}–${hi}）`, x + 64, ry + 16, 14.5, '#1f2d28', 600)
    text(ctx, `${((counts[i] / total) * 100).toFixed(1)}%`, x + w - 18, ry + 16, 14, '#14532d', 700, 'right')
  }
}

function drawStats(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const st = store.scene!.stats
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, x, y, w, h, 12); ctx.fill()
  ctx.strokeStyle = '#e2e8e4'; roundRect(ctx, x, y, w, h, 12); ctx.stroke()
  text(ctx, '数据概览', x + 18, y + 34, 18, '#123524', 800)
  const items: Array<[string, string | number, string]> = [
    ['保护地边界', st.paTotal, '#14532d'],
    ['源斑块', st.sourceTotal, '#d97706'],
    ['一般斑块', st.generalTotal.toLocaleString(), '#4f9d63'],
    ['物种点位', st.speciesTotal, '#e85d75'],
    ['生态廊道', st.corridorTotal, '#2f6fed'],
    ['夹点 / 踏脚石', `${st.pinchTotal} / ${st.stoneTotal}`, '#dc2626']
  ]
  const cw = (w - 36 - 16) / 3
  const chh = (h - 70 - 12) / 2
  items.forEach((it, i) => {
    const cx = x + 18 + (i % 3) * (cw + 8)
    const cy = y + 52 + Math.floor(i / 3) * (chh + 8)
    ctx.fillStyle = '#f7f9f8'
    roundRect(ctx, cx, cy, cw, chh, 8); ctx.fill()
    text(ctx, String(it[1]), cx + 14, cy + chh * 0.52, 24, it[2], 800)
    text(ctx, it[0], cx + 14, cy + chh * 0.82, 13, '#5b6b62')
  })
}

function drawCorridorTable(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, maxH: number) {
  const corridors = store.scene!.corridors
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, x, y, w, maxH, 12); ctx.fill()
  ctx.strokeStyle = '#e2e8e4'; roundRect(ctx, x, y, w, maxH, 12); ctx.stroke()
  text(ctx, '生态廊道与夹点一览表', x + 18, y + 34, 18, '#123524', 800)
  const cols = [18, 70, 250, 150, 90, w - 18 - (18 + 70 + 250 + 150 + 90)]
  const headY = y + 52
  ctx.fillStyle = '#14532d'
  roundRect(ctx, x + 14, headY, w - 28, 30, 6); ctx.fill()
  const heads = ['#', '编号', '廊道名称', '连接源斑块', '长度km', '夹点']
  let cx = x + 26
  heads.forEach((hd, i) => { text(ctx, hd, cx, headY + 20, 13, '#fff', 700); cx += cols[i] })
  const rowH = 22
  const pinchesByC = new Map<string, number>()
  for (const p of store.scene!.pinches) pinchesByC.set(p.corridorId, (pinchesByC.get(p.corridorId) ?? 0) + 1)
  const shown = Math.min(corridors.length, Math.floor((maxH - 96) / rowH) + 1)
  corridors.slice(0, shown).forEach((c, i) => {
    const ry = headY + 38 + i * rowH
    if (i % 2 === 0) { ctx.fillStyle = '#f6f9f7'; ctx.fillRect(x + 14, ry - 16, w - 28, rowH) }
    let px = x + 26
    const vals = [String(i + 1), c.id, c.name + (c.key ? ' ★' : ''), `${c.fromId}→${c.toId}`, c.lengthKm.toFixed(1), String(pinchesByC.get(c.id) ?? 0)]
    vals.forEach((v, j) => {
      const color = j === 2 && c.key ? '#b45309' : '#33443c'
      text(ctx, v.length > (j === 2 ? 17 : 12) ? v.slice(0, j === 2 ? 16 : 11) + '…' : v, px, ry, 12, color, j === 1 ? 700 : 400)
      px += cols[j]
    })
  })
}

function renderMapPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, version: 'A' | 'B', title: string, accent: string, zoom?: number) {
  // 标题条
  ctx.fillStyle = accent
  roundRect(ctx, x, y - 38, w, 30, 8); ctx.fill()
  text(ctx, title, x + 16, y - 17, 16, '#ffffff', 800)
  const mapCanvas = document.createElement('canvas')
  mapCanvas.width = w
  mapCanvas.height = h
  const fit = Math.min(w / 120, h / 90)
  const cam = zoom
    ? { k: fit * zoom, cx: 58, cy: 45 }
    : { k: fit * 0.98, cx: 60, cy: 45 }
  renderSceneToCanvas(mapCanvas, store.scene!, version, cam, w, h)
  ctx.save()
  roundRect(ctx, x, y, w, h, 10)
  ctx.clip()
  ctx.drawImage(mapCanvas, x, y)
  ctx.restore()
  ctx.strokeStyle = '#cdd8d1'; ctx.lineWidth = 2
  roundRect(ctx, x, y, w, h, 10); ctx.stroke()
}

export function buildReportCanvas(): HTMLCanvasElement {
  const compare = store.mode === 'split' || store.scenario
  const H = compare ? 1600 : 1400
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)

  if (compare) {
    drawHeader(ctx, '左右分屏比对 · G321 新建省道道路干扰前后阻力色带（汇报版）')
    renderMapPanel(ctx, 40, 176, 900, 690, 'A', '方案 A · 道路干扰前基准赋值（G321 规划线位无阻隔）', '#1d6b46')
    renderMapPanel(ctx, 980, 176, 900, 690, 'B', '方案 B · 道路干扰后赋值（G321 建成强阻隔 + 缓冲干扰）', '#b91c1c', 1.28)
    // 差异结论条
    ctx.fillStyle = '#fef3c7'
    roundRect(ctx, 40, 884, 1840, 64, 10); ctx.fill()
    ctx.strokeStyle = '#f0d9a8'; roundRect(ctx, 40, 884, 1840, 64, 10); ctx.stroke()
    text(ctx, '关键发现：青岚跨河廊道 C-07 中段夹点 PP-01（44.6, 45.0 km）被在建 G321 省道切断；B 版色带沿道路形成连续高阻力（红/橙）阻隔带，夹点两侧 SP-03 云岭山南麓源斑块与 SP-08 清溪河北岸源斑块连通性中断。', 60, 912, 15.5, '#7c2d12', 700)
    text(ctx, '处置建议：在 TS-01 / TS-02 / TS-03 三处补植乡土踏脚石（合计约 0.52 km²），同步设置 G321 野生动物下穿通道与两侧防护林带，恢复廊道网络连通。', 60, 938, 14.5, '#92400e')
    drawLegendCard(ctx, 40, 972, 470, 560, 'B', '阻力七级图例（两版同标尺）')
    drawStats(ctx, 530, 972, 560, 190)
    // 踏脚石清单（自适应换行）
    ctx.fillStyle = '#ffffff'; roundRect(ctx, 530, 1182, 560, 350, 12); ctx.fill()
    ctx.strokeStyle = '#e2e8e4'; roundRect(ctx, 530, 1182, 560, 350, 12); ctx.stroke()
    text(ctx, '需补踏脚石清单与施工建议', 548, 1218, 17, '#0f766e', 800)
    let sy = 1248
    for (const st of store.scene!.stones) {
      sy = wrapText(ctx, `${st.id} ${st.name.replace('踏脚石 ', '')}（建议面积 ${st.areaKm2} km²）：${st.note}`, 548, sy, 524, 12.5, 19, '#33443c', 600) + 12
    }
    wrapText(ctx, '施工设计单位应结合 G321 路基断面同步预留动物通道，踏脚石斑块建议采用乡土阔叶树种（栲类、青冈、桢楠）混植并设置三年养护期。', 548, sy + 6, 524, 12.5, 19, '#7c2d12')
    drawCorridorTable(ctx, 1110, 972, 770, 560)
    drawFooter(ctx, H)
  } else {
    drawHeader(ctx, '生态廊道规划斑块与阻力面全景布局图（单屏总览 · 汇报版）')
    renderMapPanel(ctx, 40, 150, 1250, 1170, store.mainVersion, `规划区全景 · 方案 ${store.mainVersion} 阻力赋值 · ${store.scene!.stats.patchTotal.toLocaleString()} 个斑块`, '#14532d')
    drawLegendCard(ctx, 1320, 150, 560, 400, store.mainVersion)
    drawStats(ctx, 1320, 570, 560, 190)
    drawCorridorTable(ctx, 1320, 780, 560, 560)
    drawFooter(ctx, H)
  }
  return canvas
}

export function downloadReport() {
  try {
    const canvas = buildReportCanvas()
    canvas.toBlob((blob) => {
      if (!blob) throw new Error('PNG 编码失败')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `青岚流域生态廊道布局图_汇报版_${store.scenario || store.mode === 'split' ? '道路干扰比对' : '全区总览'}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    }, 'image/png')
    return true
  } catch (err: any) {
    console.error(err)
    return false
  }
}

export function snapshotCurrent(): boolean {
  const pane = store.mode === 'split' ? (getView('left') ?? getView('main')) : getView('main')
  if (!pane) return false
  try {
    pane.canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `地图当前视图_${pane.paneId}_${Date.now()}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    }, 'image/png')
    return true
  } catch {
    return false
  }
}
