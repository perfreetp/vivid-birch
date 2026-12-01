<script setup lang="ts">
import { computed, ref } from 'vue'
import { store, setThreshold, resetThresholds, applyCostParams, toast } from '../state/store'
import { CLASS_COLORS, CLASS_NAMES, LayerKey, HabitatKey } from '../types'

const trackEl = ref<HTMLElement | null>(null)
const dragIdx = ref(-1)

const grid = computed(() => store.scene?.versions[store.paramsVersion].grid ?? null)
const classCounts = computed(() => {
  const counts = [0, 0, 0, 0, 0, 0, 0]
  const g = grid.value
  if (!g) return counts
  for (let i = 0; i < g.length; i++) {
    const v = g[i]
    let ci = 6
    for (let k = 0; k < store.thresholds.length; k++) if (v < store.thresholds[k]) { ci = k; break }
    counts[ci]++
  }
  return counts
})
const totalCells = computed(() => classCounts.value.reduce((a, b) => a + b, 0) || 1)

function rangeOf(i: number): [number, number] {
  const lo = i === 0 ? 0 : store.thresholds[i - 1]
  const hi = i === 6 ? 100 : store.thresholds[i]
  return [lo, hi]
}

function valueFromEvent(e: PointerEvent) {
  const el = trackEl.value
  if (!el) return 0
  const r = el.getBoundingClientRect()
  return Math.round(((e.clientX - r.left) / r.width) * 100)
}
function onHandleDown(i: number, e: PointerEvent) {
  dragIdx.value = i
  ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
}
function onTrackMove(e: PointerEvent) {
  if (dragIdx.value < 0) return
  setThreshold(dragIdx.value, valueFromEvent(e))
}
function onHandleUp() { dragIdx.value = -1 }

const layers: Array<{ key: LayerKey; label: string; color?: string }> = [
  { key: 'band', label: '七级阻力色带', color: 'linear-gradient(90deg,#1a9850,#ffffbf,#d73027)' },
  { key: 'patchFill', label: '生境斑块填充' },
  { key: 'patchOutline', label: '斑块轮廓（缩放清晰）' },
  { key: 'paBoundary', label: '保护地边界线' },
  { key: 'rivers', label: '河流水系' },
  { key: 'roads', label: '道路网络' },
  { key: 'corridors', label: '生态廊道' },
  { key: 'species', label: '物种点位 / 聚类' },
  { key: 'stones', label: '建议补植踏脚石' },
  { key: 'labels', label: '名称 / 编号标注避让' },
  { key: 'clusters', label: '密集处聚合点' }
]

const costRows = computed(() => store.scene?.habitatDefs ?? [])

function resetCost() {
  if (!store.scene) return
  const def = store.paramsVersion === 'A'
    ? { forest_evergreen: 6, forest_mixed: 12, wetland: 16, shrub: 26, grass: 38, farmland: 52, water: 62, built: 88 }
    : { forest_evergreen: 5, forest_mixed: 10, wetland: 14, shrub: 24, grass: 41, farmland: 58, water: 70, built: 93 }
  for (const k of Object.keys(def) as HabitatKey[]) store.scene.versions[store.paramsVersion].habitatCost[k] = def[k]
  applyCostParams(store.paramsVersion)
}

function openImport() { store.importOpen = true }
function exportParams() {
  if (!store.scene) return
  const data = {
    说明: '青岚流域生态廊道规划 · 阻力赋值参数',
    thresholds: store.thresholds,
    habitatCost: store.scene.versions[store.paramsVersion].habitatCost
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `阻力赋值参数_方案${store.paramsVersion}.json`
  a.click()
  URL.revokeObjectURL(a.href)
  toast('阻力赋值参数已导出 JSON 模板', 'ok')
}
</script>

<template>
  <aside class="legend-panel">
    <div class="panel-scroll">
      <section class="card data-card">
        <div class="card-title">
          <span class="ct-bar"></span>规划数据
          <span class="tag ok">已载入示例数据包</span>
        </div>
        <div class="data-meta" v-if="store.scene">
          <div><b>{{ store.scene.regionName }}</b></div>
          <div class="meta-row"><span>保护地边界</span><i>{{ store.scene.stats.paTotal }} 处</i></div>
          <div class="meta-row"><span>遥感生境斑块</span><i>{{ store.scene.stats.patchTotal.toLocaleString() }} 个</i></div>
          <div class="meta-row"><span>物种点位</span><i>{{ store.scene.stats.speciesTotal }} 条</i></div>
          <div class="meta-row"><span>阻力赋值方案</span><i>A / B 两版</i></div>
        </div>
        <div class="btn-row">
          <button class="btn primary sm" @click="openImport">⤓ 导入外部数据</button>
          <button class="btn ghost sm" @click="exportParams">导出参数</button>
        </div>
      </section>

      <section class="card">
        <div class="card-title">
          <span class="ct-bar"></span>阻力分级图例（七级）
          <span class="hint">拖动滑块调阈值</span>
        </div>
        <div
          ref="trackEl"
          class="legend-track"
          @pointermove="onTrackMove"
          @pointerup="onHandleUp"
          @pointercancel="onHandleUp"
        >
          <div class="segments">
            <div
              v-for="(c, i) in CLASS_COLORS"
              :key="i"
              class="seg"
              :style="{ background: c, flex: (rangeOf(i)[1] - rangeOf(i)[0]) }"
              :title="`${CLASS_NAMES[i]} ${rangeOf(i)[0]}–${rangeOf(i)[1]}`"
            ></div>
          </div>
          <div
            v-for="(t, i) in store.thresholds"
            :key="i"
            class="handle"
            :class="{ active: dragIdx === i }"
            :style="{ left: t + '%' }"
            @pointerdown="onHandleDown(i, $event)"
          >
            <span class="handle-val">{{ t }}</span>
            <span class="handle-grip"></span>
          </div>
        </div>
        <div class="legend-labels">
          <span>0 畅达</span><span>阻力值 0–100</span><span>100 阻隔</span>
        </div>
        <div class="class-list">
          <div v-for="(name, i) in CLASS_NAMES" :key="i" class="class-row">
            <span class="class-swatch" :style="{ background: CLASS_COLORS[i] }"></span>
            <span class="class-name">{{ name }}</span>
            <span class="class-range">{{ rangeOf(i)[0] }}–{{ rangeOf(i)[1] }}</span>
            <span class="class-count">{{ ((classCounts[i] / totalCells) * 100).toFixed(1) }}%</span>
          </div>
        </div>
        <div class="preset-row">
          <button class="btn mini" @click="resetThresholds('equal')">等距阈值</button>
          <button class="btn mini" @click="resetThresholds('quantile')">分位数</button>
          <button class="btn mini" @click="resetThresholds('default')">重置默认</button>
        </div>
        <p class="note">阈值对单屏与左右分屏同时生效，保证两版阻力色带按同一标尺可比。</p>
      </section>

      <section class="card">
        <div class="card-title"><span class="ct-bar"></span>图层控制</div>
        <div class="layer-list">
          <label v-for="l in layers" :key="l.key" class="layer-item">
            <span class="layer-swatch" :style="l.color ? { background: l.color } : {}"></span>
            <span class="layer-label">{{ l.label }}</span>
            <span class="switch" :class="{ on: store.layers[l.key] }" @click.prevent="store.layers[l.key] = !store.layers[l.key]">
              <span class="switch-knob"></span>
            </span>
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-title">
          <span class="ct-bar"></span>阻力赋值参数
          <div class="seg-mini">
            <button :class="{ on: store.paramsVersion === 'A' }" @click="store.paramsVersion = 'A'">方案A</button>
            <button :class="{ on: store.paramsVersion === 'B' }" @click="store.paramsVersion = 'B'">方案B</button>
          </div>
        </div>
        <div class="cost-table">
          <div v-for="d in costRows" :key="d.key" class="cost-row">
            <span class="cost-dot" :style="{ background: d.color }"></span>
            <span class="cost-name">{{ d.name }}</span>
            <input
              class="cost-input"
              type="number" min="0" max="100"
              :value="store.scene?.versions[store.paramsVersion].habitatCost[d.key]"
              @input="(e) => { const v = Number((e.target as HTMLInputElement).value); if (!Number.isNaN(v)) store.scene!.versions[store.paramsVersion].habitatCost[d.key] = Math.max(0, Math.min(100, v)) }"
            />
          </div>
        </div>
        <div class="btn-row">
          <button class="btn primary sm" @click="applyCostParams(store.paramsVersion)">应用并重算阻力面</button>
          <button class="btn ghost sm" @click="resetCost">恢复默认</button>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.legend-panel { width: 300px; flex: none; height: 100%; background: #f7f9f8; border-right: 1px solid #dde4df; display: flex; flex-direction: column; }
.panel-scroll { overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.card { background: #fff; border: 1px solid #e2e8e4; border-radius: 12px; padding: 12px; box-shadow: 0 1px 3px rgba(16, 40, 28, 0.05); }
.card-title { display: flex; align-items: center; gap: 7px; font-size: 13.5px; font-weight: 700; color: #123524; margin-bottom: 10px; }
.ct-bar { width: 4px; height: 14px; border-radius: 2px; background: linear-gradient(180deg, #1b7a4b, #0f5132); }
.hint { margin-left: auto; font-size: 10.5px; font-weight: 400; color: #93a198; }
.tag { font-size: 10px; padding: 2px 7px; border-radius: 999px; font-weight: 600; }
.tag.ok { background: #e3f4ea; color: #166534; }
.data-card .card-title .tag { margin-left: auto; }
.data-meta { font-size: 12px; color: #33443c; margin-bottom: 10px; }
.data-meta b { display: block; font-size: 13px; margin-bottom: 6px; color: #14532d; }
.meta-row { display: flex; justify-content: space-between; padding: 2.5px 0; color: #5b6b62; }
.meta-row i { font-style: normal; font-weight: 700; color: #1f2d28; font-variant-numeric: tabular-nums; }
.btn-row { display: flex; gap: 8px; margin-top: 8px; }
.btn { border-radius: 8px; border: 1px solid transparent; cursor: pointer; font-size: 12.5px; font-weight: 600; padding: 8px 12px; transition: all .15s; font-family: inherit; }
.btn.sm { flex: 1; padding: 7px 8px; font-size: 12px; }
.btn.primary { background: linear-gradient(135deg, #1b7a4b, #0f5132); color: #fff; box-shadow: 0 2px 8px rgba(15, 81, 50, .25); }
.btn.primary:hover { filter: brightness(1.08); }
.btn.ghost { background: #fff; border-color: #cfd9d2; color: #14532d; }
.btn.ghost:hover { background: #eef5f0; }
.btn.mini { flex: 1; padding: 5px 4px; font-size: 11px; background: #f1f5f2; border: 1px solid #dde4df; color: #33443c; border-radius: 6px; cursor: pointer; font-family: inherit; }
.btn.mini:hover { background: #e3f0e8; border-color: #9fc3ae; }

.legend-track { position: relative; height: 34px; margin: 6px 4px 22px; touch-action: none; cursor: ew-resize; }
.segments { display: flex; height: 16px; border-radius: 8px; overflow: hidden; box-shadow: inset 0 0 0 1px rgba(0,0,0,.12); }
.seg { height: 100%; }
.handle { position: absolute; top: 0; width: 14px; height: 34px; transform: translateX(-50%); cursor: ew-resize; z-index: 5; display: flex; flex-direction: column; align-items: center; }
.handle-grip { width: 4px; height: 22px; border-radius: 2px; background: #fff; border: 2px solid #1f2937; box-shadow: 0 1px 4px rgba(0,0,0,.4); margin-top: 1px; }
.handle-val { position: absolute; top: -15px; font-size: 10px; font-weight: 700; color: #1f2937; background: #fff; border: 1px solid #d7dee9; border-radius: 4px; padding: 0 4px; line-height: 14px; opacity: 0; transition: opacity .12s; pointer-events: none; }
.handle:hover .handle-val, .handle.active .handle-val { opacity: 1; }
.handle.active .handle-grip { background: #f59e0b; border-color: #92400e; }
.legend-labels { display: flex; justify-content: space-between; font-size: 10px; color: #8a978f; margin: 0 2px 8px; }
.class-list { display: flex; flex-direction: column; gap: 3px; }
.class-row { display: grid; grid-template-columns: 14px 1fr auto auto; gap: 7px; align-items: center; font-size: 11.5px; padding: 2px 0; }
.class-swatch { width: 14px; height: 14px; border-radius: 4px; border: 1px solid rgba(0,0,0,.12); }
.class-name { color: #33443c; }
.class-range { color: #8a978f; font-variant-numeric: tabular-nums; font-size: 10.5px; }
.class-count { color: #14532d; font-weight: 700; font-variant-numeric: tabular-nums; width: 42px; text-align: right; }
.preset-row { display: flex; gap: 6px; margin-top: 10px; }
.note { font-size: 10.5px; color: #93a198; line-height: 1.5; margin: 8px 0 0; }

.layer-list { display: flex; flex-direction: column; }
.layer-item { display: flex; align-items: center; gap: 8px; padding: 5px 0; cursor: pointer; font-size: 12.5px; color: #33443c; }
.layer-swatch { width: 16px; height: 10px; border-radius: 3px; border: 1px solid rgba(0,0,0,.15); flex: none; }
.layer-label { flex: 1; }
.switch { width: 34px; height: 19px; border-radius: 999px; background: #c8d2cb; position: relative; transition: background .18s; flex: none; }
.switch.on { background: #1b7a4b; }
.switch-knob { position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: left .18s; }
.switch.on .switch-knob { left: 17px; }

.seg-mini { margin-left: auto; display: flex; border: 1px solid #cfd9d2; border-radius: 7px; overflow: hidden; }
.seg-mini button { border: none; background: #fff; font-size: 11px; padding: 3px 9px; cursor: pointer; color: #5b6b62; font-family: inherit; }
.seg-mini button.on { background: #14532d; color: #fff; }
.cost-table { display: flex; flex-direction: column; gap: 4px; }
.cost-row { display: grid; grid-template-columns: 12px 1fr 52px; gap: 8px; align-items: center; font-size: 12px; }
.cost-dot { width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(0,0,0,.12); }
.cost-name { color: #33443c; }
.cost-input { width: 52px; padding: 3px 4px; border: 1px solid #d7dee9; border-radius: 6px; font-size: 12px; text-align: center; font-family: inherit; color: #1f2d28; }
.cost-input:focus { outline: none; border-color: #1b7a4b; box-shadow: 0 0 0 2px rgba(27,122,75,.15); }
</style>
