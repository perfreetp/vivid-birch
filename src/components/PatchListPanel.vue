<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import EChart from './EChart.vue'
import {
  store, selectPatch, selectCorridor, selectPinch, selectStone, enterScenario, toggleMode
} from '../state/store'
import { HABITAT_DEFS } from '../data/scene'
import { CLASS_COLORS, classOfSafe } from './chart-helpers'
import type { Patch } from '../types'

const ROW_H = 58
const scrollEl = ref<HTMLElement | null>(null)
const scrollTop = ref(0)

const habitatOptions = HABITAT_DEFS

const filtered = computed<Patch[]>(() => {
  const s = store.scene
  if (!s) return []
  const q = store.listQuery.trim().toLowerCase()
  const list = s.patches.filter((p) => {
    if (store.listKind !== 'all' && p.kind !== store.listKind) return false
    if (store.listHabitat !== 'all' && p.habitat !== store.listHabitat) return false
    if (store.listPa !== 'all' && p.paId !== store.listPa) return false
    if (q && !(p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || (p.paId || '').toLowerCase().includes(q))) return false
    return true
  })
  list.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'source' ? -1 : 1
    return b.areaKm2 - a.areaKm2
  })
  return list
})

const visibleRows = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_H) - 4)
  const end = Math.min(filtered.value.length, Math.ceil((scrollTop.value + (scrollEl.value?.clientHeight ?? 600)) / ROW_H) + 4)
  return filtered.value.slice(start, end).map((p, i) => ({ p, i: start + i }))
})

function onScroll() {
  scrollTop.value = scrollEl.value?.scrollTop ?? 0
}

watch(() => store.selectedPatchId, async (id) => {
  if (!id) return
  await nextTick()
  const i = filtered.value.findIndex((p) => p.id === id)
  if (i >= 0 && scrollEl.value) {
    scrollEl.value.scrollTop = Math.max(0, i * ROW_H - 140)
    scrollTop.value = scrollEl.value.scrollTop
  }
})

const selectedPatch = computed(() => store.scene?.patches.find((p) => p.id === store.selectedPatchId) ?? null)
const selectedCorridor = computed(() => store.scene?.corridors.find((c) => c.id === store.selectedCorridorId) ?? null)
const selectedPinch = computed(() => store.scene?.pinches.find((p) => p.id === store.selectedPinchId) ?? null)
const selectedStone = computed(() => store.scene?.stones.find((s) => s.id === store.selectedStoneId) ?? null)

function rowClick(p: Patch) {
  selectPatch(p.id, { fly: true, source: 'list' })
}
function locateSelected() {
  if (selectedPatch.value) selectPatch(selectedPatch.value.id, { fly: true, source: 'list' })
}
function splitLocate() {
  toggleMode('split')
  if (selectedPatch.value) setTimeout(() => selectPatch(selectedPatch.value!.id, { fly: true, source: 'list' }), 80)
}

// ------------------------------------------------------------ ECharts 选项
const habitatBarOption = computed(() => {
  const s = store.scene
  if (!s) return {}
  const counts = new Map<string, number>()
  for (const p of s.patches) counts.set(p.habitat, (counts.get(p.habitat) ?? 0) + 1)
  const rows = HABITAT_DEFS.map((d) => ({ name: d.name, value: counts.get(d.key) ?? 0, color: d.color }))
  return {
    grid: { left: 8, right: 46, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: any) => `${ps[0].name}<br/>斑块数：${ps[0].value.toLocaleString()}` },
    xAxis: {
      type: 'value', splitNumber: 4,
      axisLabel: { color: '#7a877f', fontSize: 10, formatter: (v: number) => (v >= 1000 ? (v / 1000) + 'k' : String(v)) },
      splitLine: { lineStyle: { color: '#eef2ef' } }
    },
    yAxis: {
      type: 'category', inverse: true, data: rows.map((r) => r.name),
      axisLabel: { color: '#33443c', fontSize: 11 }, axisLine: { lineStyle: { color: '#d7dee9' } }, axisTick: { show: false }
    },
    series: [{
      type: 'bar', data: rows.map((r) => ({ value: r.value, itemStyle: { color: r.color, borderRadius: [0, 4, 4, 0] } })),
      barWidth: 13, label: { show: true, position: 'right', fontSize: 10, color: '#5b6b62', formatter: (p: any) => p.value.toLocaleString() }
    }]
  }
})

const histOption = computed(() => {
  const s = store.scene
  if (!s) return {}
  const grid = s.versions[store.paramsVersion].grid
  const BINS = 20
  const counts = new Array(BINS).fill(0)
  for (let i = 0; i < grid.length; i++) {
    const b = Math.min(BINS - 1, Math.floor(grid[i] / 5))
    counts[b]++
  }
  const data = counts.map((c, i) => {
    const mid = i * 5 + 2.5
    let ci = 6
    for (let k = 0; k < store.thresholds.length; k++) if (mid < store.thresholds[k]) { ci = k; break }
    return { value: [mid, c], itemStyle: { color: CLASS_COLORS[ci], borderRadius: [2, 2, 0, 0] } }
  })
  return {
    grid: { left: 8, right: 14, top: 26, bottom: 30, containLabel: true },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => {
        const i = Math.max(0, Math.min(BINS - 1, Math.floor(p.value[0] / 5)))
        return `阻力 ${i * 5}–${i * 5 + 5}<br/>网格数：${p.value[1].toLocaleString()}`
      }
    },
    xAxis: {
      type: 'value', min: 0, max: 100, interval: 10,
      axisLabel: { color: '#7a877f', fontSize: 9 },
      axisLine: { show: true, lineStyle: { color: '#d7dee9' } },
      splitLine: { show: false },
      name: '阻力值', nameLocation: 'middle', nameGap: 22,
      nameTextStyle: { color: '#7a877f', fontSize: 10 }
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: '#7a877f', fontSize: 10 },
      splitLine: { lineStyle: { color: '#eef2ef' } }
    },
    series: [{
      type: 'bar', data, barWidth: 11,
      markLine: {
        symbol: 'none', silent: true,
        data: store.thresholds.map((t) => ({ xAxis: t })),
        lineStyle: { color: '#111827', type: 'dashed', width: 1.2 },
        label: { show: false }
      }
    }]
  }
})

const corridorStats = computed(() => {
  const s = store.scene
  if (!s) return []
  return [
    { label: '源斑块', value: s.stats.sourceTotal, color: '#14532d' },
    { label: '一般斑块', value: s.stats.generalTotal.toLocaleString(), color: '#4f9d63' },
    { label: '廊道', value: s.stats.corridorTotal, color: '#2f6fed' },
    { label: '夹点', value: s.stats.pinchTotal, color: '#dc2626' },
    { label: '踏脚石', value: s.stats.stoneTotal, color: '#0d9488' },
    { label: '物种点', value: s.stats.speciesTotal, color: '#e85d75' }
  ]
})

const paOptions = computed(() => store.scene?.protectedAreas ?? [])
</script>

<template>
  <aside class="right-panel">
    <div class="tabs">
      <button :class="{ on: store.rightTab === 'patches' }" @click="store.rightTab = 'patches'">
        斑块列表 <span class="tab-badge">{{ store.scene?.stats.patchTotal.toLocaleString() ?? 0 }}</span>
      </button>
      <button :class="{ on: store.rightTab === 'charts' }" @click="store.rightTab = 'charts'">统计分析</button>
      <button :class="{ on: store.rightTab === 'corridors' }" @click="store.rightTab = 'corridors'">廊道夹点</button>
    </div>

    <!-- ================= 斑块列表 ================= -->
    <div v-if="store.rightTab === 'patches'" class="tab-body">
      <!-- 选中详情 -->
      <div v-if="selectedPatch" class="detail-card" :class="{ source: selectedPatch.kind === 'source' }">
        <div class="dc-head">
          <span class="dc-kind" :class="selectedPatch.kind">{{ selectedPatch.kind === 'source' ? '源斑块' : '一般斑块' }}</span>
          <span class="dc-id">{{ selectedPatch.id }}</span>
          <button class="dc-close" @click="store.selectedPatchId = null">×</button>
        </div>
        <div class="dc-name">{{ selectedPatch.name }}</div>
        <div class="dc-grid">
          <div><span>生境类型</span><b><i class="dot" :style="{ background: HABITAT_DEFS.find(d => d.key === selectedPatch!.habitat)?.color }"></i>{{ HABITAT_DEFS.find(d => d.key === selectedPatch!.habitat)?.name }}</b></div>
          <div><span>面积</span><b>{{ selectedPatch.areaKm2 >= 1 ? selectedPatch.areaKm2.toFixed(2) + ' km²' : (selectedPatch.areaKm2 * 100).toFixed(1) + ' 公顷' }}</b></div>
          <div><span>中心阻力</span><b>{{ selectedPatch.resistance.toFixed(1) }} 级{{ classOfSafe(selectedPatch.resistance, store.thresholds) + 1 }}</b></div>
          <div><span>保护地编号</span><b>{{ selectedPatch.paId || '—' }}</b></div>
          <div v-if="selectedPatch.species != null"><span>记录物种</span><b>{{ selectedPatch.species }} 种</b></div>
        </div>
        <div class="dc-actions">
          <button class="btn primary xs" @click="locateSelected">◎ 图上定位</button>
          <button class="btn ghost xs" @click="splitLocate">⇄ 分屏同步定位</button>
        </div>
      </div>

      <div v-else-if="selectedCorridor || selectedPinch || selectedStone" class="detail-card info">
        <template v-if="selectedPinch">
          <div class="dc-head"><span class="dc-kind pinch">夹点</span><span class="dc-id">{{ selectedPinch.id }}</span><button class="dc-close" @click="store.selectedPinchId = null">×</button></div>
          <div class="dc-name">{{ selectedPinch.name }}</div>
          <p class="dc-note">{{ selectedPinch.note }}</p>
          <div class="dc-actions"><button class="btn primary xs" @click="selectPinch(selectedPinch.id)">◎ 定位夹点</button></div>
        </template>
        <template v-else-if="selectedStone">
          <div class="dc-head"><span class="dc-kind stone">踏脚石</span><span class="dc-id">{{ selectedStone.id }}</span><button class="dc-close" @click="store.selectedStoneId = null">×</button></div>
          <div class="dc-name">{{ selectedStone.name }}</div>
          <p class="dc-note">{{ selectedStone.note }}（建议面积 {{ selectedStone.areaKm2 }} km²）</p>
          <div class="dc-actions"><button class="btn primary xs" @click="selectStone(selectedStone.id)">◎ 定位踏脚石</button></div>
        </template>
        <template v-else-if="selectedCorridor">
          <div class="dc-head"><span class="dc-kind corridor">廊道</span><span class="dc-id">{{ selectedCorridor.id }}</span><button class="dc-close" @click="store.selectedCorridorId = null">×</button></div>
          <div class="dc-name">{{ selectedCorridor.name }}</div>
          <p class="dc-note">{{ selectedCorridor.fromName }} → {{ selectedCorridor.toName }}，长度 {{ selectedCorridor.lengthKm.toFixed(1) }} km{{ selectedCorridor.key ? '，重点廊道（含道路切割夹点）' : '' }}</p>
        </template>
      </div>

      <!-- 筛选 -->
      <div class="filters">
        <input v-model="store.listQuery" class="search" placeholder="搜索斑块名称 / 编号 / 保护地编号…" />
        <div class="filter-row">
          <select v-model="store.listKind">
            <option value="all">全部类型</option>
            <option value="source">仅源斑块（26）</option>
            <option value="general">仅一般斑块</option>
          </select>
          <select v-model="store.listHabitat">
            <option value="all">全部生境</option>
            <option v-for="d in habitatOptions" :key="d.key" :value="d.key">{{ d.name }}</option>
          </select>
        </div>
        <select v-model="store.listPa" class="pa-select">
          <option value="all">全部保护地</option>
          <option v-for="pa in paOptions" :key="pa.id" :value="pa.id">{{ pa.id }} {{ pa.name }}</option>
        </select>
        <div class="list-count">共 {{ filtered.length.toLocaleString() }} 个斑块（源斑块置顶）· 点击与图上联动</div>
      </div>

      <!-- 虚拟列表 -->
      <div ref="scrollEl" class="list-scroll" @scroll="onScroll">
        <div class="list-spacer" :style="{ height: filtered.length * ROW_H + 'px' }">
          <button
            v-for="row in visibleRows"
            :key="row.p.id"
            class="patch-row"
            :class="{ active: store.selectedPatchId === row.p.id, source: row.p.kind === 'source' }"
            :style="{ top: row.i * ROW_H + 'px', height: ROW_H - 6 + 'px' }"
            @click="rowClick(row.p)"
          >
            <span class="pr-color" :style="{ background: HABITAT_DEFS.find(d => d.key === row.p.habitat)?.color }"></span>
            <span class="pr-main">
              <span class="pr-name">{{ row.p.name }}</span>
              <span class="pr-sub">{{ row.p.id }}<template v-if="row.p.paId"> · {{ row.p.paId }}</template> · {{ (row.p.areaKm2 >= 1 ? row.p.areaKm2.toFixed(2) + 'km²' : (row.p.areaKm2 * 100).toFixed(0) + 'ha') }}</span>
            </span>
            <span v-if="row.p.kind === 'source'" class="pr-badge source-badge">源</span>
            <span v-else-if="row.p.notable" class="pr-badge notable-badge">名</span>
          </button>
        </div>
        <div v-if="!filtered.length" class="empty">没有符合筛选条件的斑块</div>
      </div>
    </div>

    <!-- ================= 统计图表 ================= -->
    <div v-else-if="store.rightTab === 'charts'" class="tab-body charts-body">
      <div class="stat-grid">
        <div v-for="s in corridorStats" :key="s.label" class="stat-cell">
          <b :style="{ color: s.color }">{{ s.value }}</b><span>{{ s.label }}</span>
        </div>
      </div>
      <section class="chart-card">
        <div class="chart-title">生境类型斑块数量结构</div>
        <EChart :option="habitatBarOption" height="268px" />
      </section>
      <section class="chart-card">
        <div class="chart-title">阻力值分布 · 方案{{ store.paramsVersion }}（柱色随左侧七级阈值联动）</div>
        <EChart :option="histOption" height="240px" />
        <div class="chart-hint">虚线为当前 6 个分级阈值；拖动左图图例手柄，柱色与地图色带同步变化。</div>
      </section>
    </div>

    <!-- ================= 廊道夹点 ================= -->
    <div v-else class="tab-body corridors-body">
      <button class="scenario-cta" @click="enterScenario">
        <span class="cta-icon">⚡</span>
        <span><b>道路切割夹点情景</b><small>左右分屏叠看 G321 干扰前后阻力色带，定位需补踏脚石</small></span>
      </button>

      <section class="list-section">
        <div class="section-title">生态廊道网络（{{ store.scene?.corridors.length }}）</div>
        <div class="mini-list">
          <button
            v-for="c in store.scene?.corridors ?? []"
            :key="c.id"
            class="corridor-row"
            :class="{ active: store.selectedCorridorId === c.id, key: c.key }"
            @click="selectCorridor(c.id)"
          >
            <span class="cr-id">{{ c.id }}</span>
            <span class="cr-main">
              <span class="cr-name">{{ c.name }}<i v-if="c.key" class="key-flag">重点</i></span>
              <span class="cr-sub">{{ c.fromName }} → {{ c.toName }} · {{ c.lengthKm.toFixed(1) }} km</span>
            </span>
            <span class="cr-arrow">◎</span>
          </button>
        </div>
      </section>

      <section class="list-section">
        <div class="section-title">夹点清单（{{ store.scene?.pinches.length }}）</div>
        <div class="mini-list">
          <button
            v-for="pp in store.scene?.pinches ?? []"
            :key="pp.id"
            class="pinch-row"
            :class="{ active: store.selectedPinchId === pp.id, cut: pp.cut }"
            @click="selectPinch(pp.id)"
          >
            <span class="pp-diamond" :class="pp.severity"></span>
            <span class="cr-main">
              <span class="cr-name">{{ pp.name }}</span>
              <span class="cr-sub">{{ pp.id }} · {{ pp.note.slice(0, 34) }}…</span>
            </span>
          </button>
        </div>
      </section>

      <section class="list-section">
        <div class="section-title">需补踏脚石（{{ store.scene?.stones.length }}）</div>
        <div class="mini-list">
          <button v-for="st in store.scene?.stones ?? []" :key="st.id" class="stone-row" @click="selectStone(st.id)">
            <span class="st-diamond">＋</span>
            <span class="cr-main">
              <span class="cr-name">{{ st.name }}</span>
              <span class="cr-sub">{{ st.note }}</span>
            </span>
          </button>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.right-panel { width: 340px; flex: none; height: 100%; background: #f7f9f8; border-left: 1px solid #dde4df; display: flex; flex-direction: column; min-height: 0; }
.tabs { display: flex; flex: none; border-bottom: 1px solid #dde4df; background: #fff; }
.tabs button { flex: 1; padding: 11px 4px; border: none; background: none; font-size: 12.5px; font-weight: 600; color: #5b6b62; cursor: pointer; border-bottom: 2.5px solid transparent; font-family: inherit; white-space: nowrap; }
.tabs button.on { color: #0f5132; border-bottom-color: #1b7a4b; }
.tab-badge { display: inline-block; margin-left: 3px; font-size: 10px; background: #e3f4ea; color: #166534; border-radius: 999px; padding: 0 6px; font-weight: 700; }
.tab-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }

.detail-card { margin: 10px 10px 0; background: #fff; border: 1px solid #cfe3d7; border-left: 4px solid #1b7a4b; border-radius: 10px; padding: 11px 12px; box-shadow: 0 2px 8px rgba(15, 81, 50, .08); flex: none; }
.detail-card.source { border-left-color: #d97706; background: linear-gradient(180deg, #fffdf7, #fff); }
.detail-card.info { border-left-color: #2f6fed; }
.dc-head { display: flex; align-items: center; gap: 8px; }
.dc-kind { font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #e3f4ea; color: #166534; }
.dc-kind.source { background: #fef3c7; color: #92400e; }
.dc-kind.pinch { background: #fee2e2; color: #b91c1c; }
.dc-kind.stone { background: #ccfbf1; color: #0f766e; }
.dc-kind.corridor { background: #dbeafe; color: #1d4ed8; }
.dc-id { font-size: 11px; color: #8a978f; font-variant-numeric: tabular-nums; }
.dc-close { margin-left: auto; border: none; background: none; font-size: 17px; color: #93a198; cursor: pointer; line-height: 1; }
.dc-name { font-size: 14.5px; font-weight: 700; color: #123524; margin: 6px 0 8px; line-height: 1.35; }
.dc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
.dc-grid > div { display: flex; flex-direction: column; gap: 1px; }
.dc-grid span { font-size: 10.5px; color: #93a198; }
.dc-grid b { font-size: 12px; color: #1f2d28; font-weight: 600; display: flex; align-items: center; gap: 5px; }
.dot { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
.dc-note { font-size: 11.5px; color: #5b6b62; line-height: 1.6; margin: 0 0 8px; }
.dc-actions { display: flex; gap: 8px; margin-top: 9px; }
.btn { border-radius: 7px; border: 1px solid transparent; cursor: pointer; font-weight: 600; font-family: inherit; transition: all .15s; }
.btn.xs { flex: 1; padding: 6px 8px; font-size: 11.5px; }
.btn.primary { background: linear-gradient(135deg, #1b7a4b, #0f5132); color: #fff; }
.btn.primary:hover { filter: brightness(1.08); }
.btn.ghost { background: #fff; border-color: #cfd9d2; color: #14532d; }
.btn.ghost:hover { background: #eef5f0; }

.filters { padding: 10px 10px 6px; flex: none; display: flex; flex-direction: column; gap: 7px; }
.search { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #d7dee9; border-radius: 8px; font-size: 12.5px; font-family: inherit; background: #fff; color: #1f2d28; }
.search:focus { outline: none; border-color: #1b7a4b; box-shadow: 0 0 0 2px rgba(27,122,75,.14); }
.filter-row { display: flex; gap: 7px; }
.filter-row select, .pa-select { flex: 1; padding: 6px 8px; border: 1px solid #d7dee9; border-radius: 7px; font-size: 11.5px; font-family: inherit; background: #fff; color: #33443c; min-width: 0; }
.list-count { font-size: 10.5px; color: #93a198; }

.list-scroll { flex: 1; min-height: 0; overflow-y: auto; position: relative; margin: 0 6px 8px; }
.list-spacer { position: relative; width: 100%; }
.patch-row {
  position: absolute; left: 0; right: 0; display: flex; align-items: center; gap: 9px; width: calc(100% - 4px);
  margin: 0 2px; padding: 7px 9px; background: #fff; border: 1px solid #e6ece8; border-radius: 9px;
  cursor: pointer; text-align: left; font-family: inherit; transition: background .12s, border-color .12s;
}
.patch-row:hover { background: #f2f8f4; border-color: #b9d4c4; }
.patch-row.active { background: #e7f4ec; border-color: #1b7a4b; box-shadow: inset 3px 0 0 #1b7a4b; }
.patch-row.source { border-color: #ecd9a8; background: #fffdf6; }
.patch-row.source.active { border-color: #d97706; background: #fdf3df; box-shadow: inset 3px 0 0 #d97706; }
.pr-color { width: 12px; height: 12px; border-radius: 3px; flex: none; border: 1px solid rgba(0,0,0,.12); }
.pr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.pr-name { font-size: 12.5px; font-weight: 600; color: #1f2d28; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pr-sub { font-size: 10.5px; color: #8a978f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.pr-badge { flex: none; font-size: 10px; font-weight: 700; border-radius: 5px; padding: 2px 6px; }
.source-badge { background: #d97706; color: #fff; }
.notable-badge { background: #e3f4ea; color: #166534; }
.empty { text-align: center; color: #93a198; font-size: 12px; padding: 40px 0; }

.charts-body { overflow-y: auto; padding: 10px; gap: 10px; }
.stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; flex: none; }
.stat-cell { background: #fff; border: 1px solid #e2e8e4; border-radius: 9px; padding: 9px 4px; text-align: center; display: flex; flex-direction: column; gap: 2px; }
.stat-cell b { font-size: 17px; font-variant-numeric: tabular-nums; }
.stat-cell span { font-size: 10.5px; color: #8a978f; }
.chart-card { background: #fff; border: 1px solid #e2e8e4; border-radius: 12px; padding: 10px 8px 6px; }
.chart-title { font-size: 12.5px; font-weight: 700; color: #123524; padding: 0 4px 6px; line-height: 1.4; }
.chart-hint { font-size: 10.5px; color: #93a198; padding: 4px 6px 6px; line-height: 1.5; }

.corridors-body { overflow-y: auto; padding: 10px; gap: 12px; }
.scenario-cta { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; padding: 12px; border: none; border-radius: 12px; cursor: pointer; font-family: inherit; background: linear-gradient(135deg, #b91c1c, #7f1d1d); color: #fff; box-shadow: 0 6px 18px rgba(127,29,29,.3); flex: none; }
.scenario-cta:hover { filter: brightness(1.1); }
.cta-icon { font-size: 22px; }
.scenario-cta b { display: block; font-size: 13.5px; }
.scenario-cta small { display: block; font-size: 10.5px; opacity: .88; margin-top: 3px; line-height: 1.4; }
.list-section { background: #fff; border: 1px solid #e2e8e4; border-radius: 12px; padding: 10px; }
.section-title { font-size: 12.5px; font-weight: 700; color: #123524; margin-bottom: 8px; }
.mini-list { display: flex; flex-direction: column; gap: 5px; max-height: 300px; overflow-y: auto; }
.corridor-row, .pinch-row, .stone-row { display: flex; align-items: center; gap: 9px; width: 100%; text-align: left; background: #f8faf9; border: 1px solid #e6ece8; border-radius: 9px; padding: 8px 9px; cursor: pointer; font-family: inherit; }
.corridor-row:hover, .pinch-row:hover, .stone-row:hover { background: #eef5f0; }
.corridor-row.active, .pinch-row.active, .stone-row.active { border-color: #1b7a4b; background: #e7f4ec; }
.corridor-row.key { border-color: #f0d9a8; background: #fffdf6; }
.pinch-row.cut { border-color: #f3b4b4; background: #fef6f6; }
.cr-id { font-size: 10.5px; font-weight: 700; color: #2f6fed; background: #dbeafe; border-radius: 5px; padding: 2px 5px; flex: none; font-variant-numeric: tabular-nums; }
.pinch-row.cut .pp-diamond { background: #dc2626; }
.cr-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cr-name { font-size: 12px; font-weight: 600; color: #1f2d28; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 5px; }
.cr-sub { font-size: 10.5px; color: #8a978f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cr-arrow { color: #1b7a4b; font-size: 14px; flex: none; }
.key-flag { font-style: normal; font-size: 9.5px; background: #d97706; color: #fff; border-radius: 4px; padding: 0 5px; font-weight: 700; }
.pp-diamond { width: 11px; height: 11px; transform: rotate(45deg); background: #fbbf24; border: 1.5px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.15); flex: none; }
.pp-diamond.mid { background: #f59e0b; }
.pp-diamond.high { background: #dc2626; }
.st-diamond { width: 16px; height: 16px; transform: rotate(45deg); background: #0d9488; color: #fff; font-size: 12px; display: flex; align-items: center; justify-content: center; border-radius: 3px; flex: none; line-height: 1; }
</style>
