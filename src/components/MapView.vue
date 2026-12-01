<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { MapRenderer, HitResult, HoverInfo } from '../map/renderer'
import { store, registerView, unregisterView, allViews, selectPatch, selectSpecies, selectPinch, selectStone, selectCorridor, PaneId } from '../state/store'
import type { Cluster } from '../types'

const props = defineProps<{
  paneId: PaneId
  version: 'A' | 'B'
  title: string
  subtitle?: string
  accent?: string
}>()

const canvasEl = ref<HTMLCanvasElement | null>(null)
let renderer: MapRenderer | null = null
const tip = ref<(HoverInfo & { x: number; y: number }) | null>(null)
const camInfo = ref({ k: 8, x: 60, y: 45 })
const clusterPopup = ref<{ x: number; y: number; cluster: Cluster } | null>(null)
let syncing = false

const isSplit = computed(() => store.mode === 'split')

function closePopup() { clusterPopup.value = null }

function onPick(hit: HitResult) {
  if (!store.scene) return
  if (hit.kind === 'patch' && hit.id) {
    selectPatch(hit.id, { source: props.paneId })
    clusterPopup.value = null
  } else if (hit.kind === 'species' && hit.id) {
    selectSpecies(hit.id)
    clusterPopup.value = null
  } else if (hit.kind === 'pinch' && hit.id) {
    selectPinch(hit.id)
    clusterPopup.value = null
  } else if (hit.kind === 'stone' && hit.id) {
    selectStone(hit.id)
    clusterPopup.value = null
  } else if (hit.kind === 'corridor' && hit.id) {
    selectCorridor(hit.id, false)
  } else if (hit.kind === 'cluster' && hit.cluster) {
    const c = hit.cluster
    clusterPopup.value = { x: Math.min(hit.sx + 12, (renderer?.W ?? 800) - 280), y: Math.max(8, hit.sy - 20), cluster: c }
    renderer?.flyTo(c.x, c.y, Math.max((renderer?.cam.k ?? 8) * 2.3, 26), 550)
  }
}

function onHover(info: HoverInfo | null, sx: number, sy: number) {
  if (!info) { tip.value = null; return }
  tip.value = { ...info, x: sx, y: sy }
}

function onCamera(c: { k: number; cx: number; cy: number }) {
  camInfo.value = { k: c.k, x: c.cx, y: c.cy }
  if (store.syncCameras && !syncing && renderer) {
    syncing = true
    for (const v of allViews()) if (v !== renderer) v.setCamera(c)
    requestAnimationFrame(() => { syncing = false })
  }
}

function zoom(f: number) {
  if (!renderer) return
  renderer.zoomAtScreen(renderer.W / 2, renderer.H / 2, f)
}
function fit() { renderer?.fitView(true) }

function pickClusterItem(item: Cluster['items'][number]) {
  if (item.kind === 'species') selectSpecies(item.id)
  else selectPatch(item.id, { source: props.paneId })
  clusterPopup.value = null
}

onMounted(() => {
  if (!canvasEl.value || !store.scene) return
  renderer = new MapRenderer(canvasEl.value, store.scene, props.paneId, () => props.version)
  renderer.onPick = onPick
  renderer.onHover = onHover
  renderer.onCamera = onCamera
  renderer.attach()
  registerView(props.paneId, renderer)
  camInfo.value = { k: renderer.cam.k, x: renderer.cam.cx, y: renderer.cam.cy }
  // 分屏初始视角更饱满
  if (store.mode === 'split') {
    const fit = Math.min(renderer.W / 120, renderer.H / 90)
    renderer.setCamera({ k: fit * 1.35, cx: 58, cy: 45 })
    camInfo.value = { k: renderer.cam.k, x: renderer.cam.cx, y: renderer.cam.cy }
  }
})

onBeforeUnmount(() => {
  if (renderer) { unregisterView(props.paneId); renderer.destroy(); renderer = null }
})

watch(() => store.sceneRev, () => renderer?.rebuild())
watch(() => store.thresholds, () => renderer?.invalidate(), { deep: true })
watch(() => store.layers, () => renderer?.invalidate(), { deep: true })
watch(() => [store.selectedPatchId, store.selectedCorridorId, store.selectedPinchId, store.selectedSpeciesId, store.selectedStoneId, store.scenario], () => renderer?.invalidate())
watch(() => store.syncCameras, (v) => {
  if (v && renderer) {
    syncing = true
    const c = renderer.getCamera()
    for (const view of allViews()) if (view !== renderer) view.setCamera(c)
    requestAnimationFrame(() => { syncing = false })
  }
})
</script>

<template>
  <div class="map-view" :class="{ 'is-split': isSplit }">
    <div class="map-frame">
      <canvas ref="canvasEl" class="map-canvas"></canvas>

      <!-- 屏顶版本标签 -->
      <div class="pane-chip" :style="{ borderColor: props.accent || '#14532d' }">
        <span class="pane-dot" :style="{ background: props.accent || '#14532d' }"></span>
        <div class="pane-chip-text">
          <strong>{{ props.title }}</strong>
          <span>{{ props.subtitle }}</span>
        </div>
      </div>

      <!-- 缩放控件 -->
      <div class="zoom-ctrl">
        <button class="zbtn" title="放大" @click="zoom(1.5)">＋</button>
        <button class="zbtn" title="缩小" @click="zoom(1 / 1.5)">－</button>
        <button class="zbtn zfit" title="复位到全区" @click="fit">⤢</button>
      </div>

      <!-- 坐标 / 缩放读数 -->
      <div class="cam-readout">
        X {{ camInfo.x.toFixed(1) }} · Y {{ camInfo.y.toFixed(1) }} km · {{ camInfo.k.toFixed(1) }} px/km
      </div>

      <!-- 悬停提示 -->
      <div
        v-if="tip"
        class="map-tip"
        :style="{ left: Math.min(tip.x + 16, (renderer?.W ?? 900) - 260) + 'px', top: Math.min(tip.y + 14, (renderer?.H ?? 700) - 90) + 'px' }"
      >
        <div class="tip-title">{{ tip.title }}</div>
        <div class="tip-sub">{{ tip.sub }}</div>
      </div>

      <!-- 聚类散开弹卡 -->
      <div v-if="clusterPopup" class="cluster-pop" :style="{ left: clusterPopup.x + 'px', top: clusterPopup.y + 'px' }">
        <div class="cluster-head">
          <span>密集聚合 · {{ clusterPopup.cluster.items.length }} 个地物</span>
          <button class="pop-close" @click="closePopup">×</button>
        </div>
        <div class="cluster-list">
          <button v-for="it in clusterPopup.cluster.items.slice(0, 12)" :key="it.kind + it.id" class="cluster-item" @click="pickClusterItem(it)">
            <span class="ci-dot" :class="it.kind === 'species' ? 'dot-species' : 'dot-patch'"></span>
            <span class="ci-title">{{ it.title }}</span>
            <span class="ci-sub">{{ it.sub }}</span>
          </button>
          <div v-if="clusterPopup.cluster.items.length > 12" class="cluster-more">其余 {{ clusterPopup.cluster.items.length - 12 }} 个已随放大散开</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-view { flex: 1; min-width: 0; min-height: 0; display: flex; }
.map-frame { position: relative; flex: 1; min-width: 0; overflow: hidden; background: #e7ece9; }
.map-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
.map-canvas:active { cursor: grabbing; }

.pane-chip {
  position: absolute; top: 12px; left: 12px; display: flex; align-items: center; gap: 8px;
  background: rgba(255, 255, 255, 0.94); border: 1px solid #d7dee9; border-left: 4px solid #14532d;
  border-radius: 8px; padding: 7px 12px; box-shadow: 0 4px 14px rgba(15, 40, 30, 0.12);
  pointer-events: none; max-width: calc(100% - 120px);
}
.pane-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; box-shadow: 0 0 0 3px rgba(20, 83, 45, 0.12); }
.pane-chip-text { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
.pane-chip-text strong { font-size: 13px; color: #123524; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pane-chip-text span { font-size: 11px; color: #5b6b62; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.zoom-ctrl { position: absolute; right: 12px; top: 64px; display: flex; flex-direction: column; gap: 6px; }
.zbtn {
  width: 34px; height: 34px; border: 1px solid #d7dee9; background: rgba(255,255,255,0.95);
  border-radius: 8px; font-size: 18px; color: #14532d; cursor: pointer; box-shadow: 0 2px 8px rgba(15,40,30,.12);
  display: flex; align-items: center; justify-content: center; transition: all .15s;
}
.zbtn:hover { background: #14532d; color: #fff; border-color: #14532d; }
.zfit { font-size: 16px; }

.cam-readout {
  position: absolute; left: 12px; bottom: 10px; font-size: 10.5px; color: #42524a;
  background: rgba(255,255,255,0.82); padding: 3px 10px; border-radius: 5px; pointer-events: none;
  font-variant-numeric: tabular-nums; white-space: nowrap; max-width: 52%; overflow: hidden; text-overflow: ellipsis;
}

.map-tip {
  position: absolute; z-index: 20; max-width: 260px; background: rgba(17, 34, 27, 0.92); color: #fff;
  border-radius: 8px; padding: 8px 11px; pointer-events: none; box-shadow: 0 8px 24px rgba(0,0,0,.25);
}
.tip-title { font-size: 12.5px; font-weight: 700; }
.tip-sub { font-size: 11px; color: #c7d6cd; margin-top: 2px; line-height: 1.4; }

.cluster-pop {
  position: absolute; z-index: 30; width: 272px; max-height: 320px; display: flex; flex-direction: column;
  background: #fff; border: 1px solid #d7dee9; border-radius: 10px; box-shadow: 0 14px 40px rgba(15,40,30,.28);
  overflow: hidden;
}
.cluster-head {
  display: flex; justify-content: space-between; align-items: center; padding: 9px 12px;
  background: #14532d; color: #fff; font-size: 12.5px; font-weight: 700;
}
.pop-close { background: none; border: none; color: #fff; font-size: 18px; cursor: pointer; line-height: 1; padding: 0 2px; }
.cluster-list { overflow-y: auto; padding: 6px; }
.cluster-item {
  display: grid; grid-template-columns: 12px 1fr auto; gap: 7px; align-items: center; width: 100%;
  text-align: left; background: none; border: none; padding: 7px 8px; border-radius: 7px; cursor: pointer;
}
.cluster-item:hover { background: #eef5f0; }
.ci-dot { width: 9px; height: 9px; border-radius: 50%; }
.dot-species { background: #e85d75; }
.dot-patch { background: #166534; border-radius: 2px; transform: rotate(45deg); }
.ci-title { font-size: 12px; color: #1f2d28; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ci-sub { font-size: 10px; color: #8a978f; font-variant-numeric: tabular-nums; }
.cluster-more { padding: 6px 10px; font-size: 11px; color: #8a978f; }
</style>
