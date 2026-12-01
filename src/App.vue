<script setup lang="ts">
import { onMounted, ref } from 'vue'
import LegendPanel from './components/LegendPanel.vue'
import PatchListPanel from './components/PatchListPanel.vue'
import MapView from './components/MapView.vue'
import DataDialog from './components/DataDialog.vue'
import {
  store, bootScene, toast, enterScenario, exitScenario, toggleMode,
  selectPinch, selectPatch
} from './state/store'
import { downloadReport, snapshotCurrent } from './export/report'

const tourRunning = ref(false)

onMounted(() => {
  bootScene().catch((e) => {
    console.error(e)
    toast('数据场景构建失败：' + e.message, 'err')
  })
})

function onExport() {
  const ok = downloadReport()
  if (ok) toast('汇报版式布局图已生成，开始下载 PNG', 'ok')
  else toast('导出失败，请查看控制台', 'err')
}
function onSnapshot() {
  if (snapshotCurrent()) toast('当前地图视图 PNG 已导出', 'ok')
  else toast('当前没有可截图的地图', 'err')
}
function onScenario() {
  if (store.scenario) exitScenario()
  else enterScenario()
}
function locatePinch() {
  selectPinch('PP-01')
}

/** 一键导览：自动演示核心能力链路 */
async function runTour() {
  if (tourRunning.value || !store.ready) return
  tourRunning.value = true
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  toast('导览 1/5：全区几万斑块与七级阻力色带', 'info')
  store.mode = 'single'
  store.mainVersion = 'A'
  await sleep(1400)
  toast('导览 2/5：点选源斑块 → 廊道与夹点联动高亮', 'info')
  selectPatch('SP-03', { fly: true, source: 'list' })
  await sleep(1800)
  toast('导览 3/5：拖动左侧图例手柄调整七级阈值', 'info')
  store.thresholds = [12, 26, 40, 55, 71, 86]
  await sleep(1600)
  store.thresholds = [14, 28, 42, 56, 70, 84]
  toast('导览 4/5：进入道路切割情景，左右分屏比对 A/B 阻力', 'info')
  enterScenario()
  await sleep(2600)
  toast('导览 5/5：导出汇报版式布局图', 'info')
  onExport()
  tourRunning.value = false
}
</script>

<template>
  <div class="app-shell">
    <!-- 启动加载屏 -->
    <div v-if="!store.ready" class="boot-overlay">
      <div class="boot-card">
        <div class="boot-mark">
          <svg viewBox="0 0 48 48" width="56" height="56">
            <path d="M24 4C14 14 8 21 8 29a16 16 0 0 0 32 0c0-8-6-15-16-25z" fill="#1b7a4b"/>
            <path d="M24 12c-6 7-10 12-10 17a10 10 0 0 0 20 0c0-5-4-10-10-17z" fill="#7fc99b"/>
            <path d="M24 22v18" stroke="#0f3d2b" stroke-width="2.4" stroke-linecap="round"/>
          </svg>
        </div>
        <h1>生态廊道规划 · 斑块与阻力面全景查看工具</h1>
        <p>Vue 3 + ECharts + Canvas 渲染内核 · 正在构建青岚流域规划数据场景</p>
        <div class="boot-bar"><div class="boot-fill" :style="{ width: Math.round(store.bootProgress * 100) + '%' }"></div></div>
        <div class="boot-label">{{ store.bootLabel }} · {{ Math.round(store.bootProgress * 100) }}%</div>
      </div>
    </div>

    <!-- 顶栏 -->
    <header class="topbar">
      <div class="brand">
        <div class="brand-logo">
          <svg viewBox="0 0 48 48" width="30" height="30">
            <path d="M24 4C14 14 8 21 8 29a16 16 0 0 0 32 0c0-8-6-15-16-25z" fill="#ffffff"/>
            <path d="M24 12c-6 7-10 12-10 17a10 10 0 0 0 20 0c0-5-4-10-10-17z" fill="#9fd8b6"/>
            <path d="M24 22v18" stroke="#0f3d2b" stroke-width="2.6" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="brand-text">
          <h1>生态廊道规划全景工作台</h1>
          <span>斑块 · 阻力面 · 廊道夹点 · 双版比对 · 汇报导出</span>
        </div>
      </div>

      <div class="header-controls">
        <div class="seg-mode">
          <button :class="{ on: store.mode === 'single' }" @click="toggleMode('single')">单屏全景</button>
          <button :class="{ on: store.mode === 'split' }" @click="toggleMode('split')">左右分屏比对</button>
        </div>

        <div v-if="store.mode === 'single'" class="seg-mode small">
          <button :class="{ on: store.mainVersion === 'A' }" @click="store.mainVersion = 'A'">色带 A</button>
          <button :class="{ on: store.mainVersion === 'B' }" @click="store.mainVersion = 'B'">色带 B</button>
        </div>

        <button v-if="store.mode === 'split'" class="hbtn toggle" :class="{ active: store.syncCameras }" @click="store.syncCameras = !store.syncCameras" title="开启后两屏缩放平移联动（点选定位始终同步）">
          ⇔ 视角联动
        </button>

        <button class="hbtn scenario" :class="{ active: store.scenario }" @click="onScenario">
          ⚡ {{ store.scenario ? '退出夹点情景' : '道路夹点情景' }}
        </button>

        <span class="ctrl-divider"></span>
        <button class="hbtn icon" :class="{ active: store.leftOpen }" @click="store.leftOpen = !store.leftOpen" title="显示/隐藏左侧图例面板">图例</button>
        <button class="hbtn icon" :class="{ active: store.rightOpen }" @click="store.rightOpen = !store.rightOpen" title="显示/隐藏右侧斑块列表">列表</button>
        <button class="hbtn icon" @click="runTour" :disabled="tourRunning" title="自动演示核心功能链路">{{ tourRunning ? '导览中…' : '一键导览' }}</button>
        <span class="ctrl-divider"></span>
        <button class="hbtn" @click="store.importOpen = true">⤓ 导入数据</button>
        <button class="hbtn" @click="onSnapshot" title="导出当前地图视图 PNG">📷 截图</button>
        <button class="hbtn primary" @click="onExport">⤓ 导出汇报图</button>
      </div>
    </header>

    <!-- 工作区 -->
    <main class="workspace">
      <LegendPanel v-if="store.ready && store.leftOpen" />
      <button v-if="store.ready && !store.leftOpen" class="rail rail-left" @click="store.leftOpen = true" title="展开图例面板">
        <span>图例 / 阈值</span><b>▸</b>
      </button>

      <section class="map-area">
        <MapView
          v-if="store.ready && store.mode === 'single'"
          pane-id="main"
          :version="store.mainVersion"
          title="全区格局 · 斑块与七级阻力面"
          :subtitle="`${store.scene?.regionName ?? ''} · 方案 ${store.mainVersion} · ${store.scene?.stats.patchTotal.toLocaleString()} 斑块`"
          accent="#14532d"
        />
        <template v-else-if="store.ready">
          <MapView
            pane-id="left"
            version="A"
            title="左屏 · 方案 A 道路干扰前"
            subtitle="基准阻力赋值 v1.2 · G321 为规划线位"
            accent="#1d6b46"
          />
          <div class="split-divider">
            <span class="divider-tag">VS</span>
          </div>
          <MapView
            pane-id="right"
            version="B"
            title="右屏 · 方案 B 道路干扰后"
            subtitle="重标定赋值 v2.0 · G321 建成强阻隔"
            accent="#b91c1c"
          />
        </template>

        <!-- 情景横幅 -->
        <div v-if="store.scenario" class="scenario-banner">
          <span class="sb-pulse"></span>
          <div class="sb-text">
            <b>道路切割夹点情景：PP-01「青岚夹点」</b>
            <span>G321 新建省道切开 C-07 廊道中段两侧斑块 · 左/右色带差异即干扰前后阻力 · 青/绿菱形为建议补植踏脚石 TS-01~03</span>
          </div>
          <button class="sb-btn" @click="locatePinch">◎ 定位夹点</button>
          <button class="sb-x" @click="exitScenario">退出 ✕</button>
        </div>

        <!-- 操作提示（单屏时居中底部） -->
        <div v-if="store.mode === 'single'" class="map-hint">滚轮缩放 · 拖拽平移 · 双击放大 · 点击斑块/廊道/夹点/聚合点联动</div>
      </section>

      <button v-if="store.ready && !store.rightOpen" class="rail rail-right" @click="store.rightOpen = true" title="展开斑块列表面板">
        <b>◂</b><span>斑块列表</span>
      </button>
      <PatchListPanel v-if="store.ready && store.rightOpen" />
    </main>

    <!-- 状态栏 -->
    <footer class="statusbar">
      <span class="sb-item">● {{ store.scene?.regionName ?? '加载中' }}</span>
      <span class="sb-item tnum">保护地 {{ store.scene?.stats.paTotal ?? 0 }} · 源斑块 {{ store.scene?.stats.sourceTotal ?? 0 }} · 一般斑块 {{ (store.scene?.stats.generalTotal ?? 0).toLocaleString() }}</span>
      <span class="sb-item tnum">廊道 {{ store.scene?.stats.corridorTotal ?? 0 }} · 夹点 {{ store.scene?.stats.pinchTotal ?? 0 }} · 踏脚石 {{ store.scene?.stats.stoneTotal ?? 0 }}</span>
      <span class="sb-spacer"></span>
      <span class="sb-item">渲染：Canvas2D 分层 Path2D（DPR 自适应 · 空间索引命中）</span>
      <span class="sb-item tech">Vue 3 · TypeScript · ECharts 5 · Vite</span>
    </footer>

    <DataDialog />

    <!-- Toast -->
    <transition name="toast">
      <div v-if="store.toast" :key="store.toast.id" class="toast" :class="store.toast.kind">
        <span class="toast-ico">{{ store.toast.kind === 'ok' ? '✓' : store.toast.kind === 'err' ? '!' : 'ℹ' }}</span>
        {{ store.toast.text }}
      </div>
    </transition>
  </div>
</template>

<style scoped>
.app-shell { height: 100vh; display: flex; flex-direction: column; background: var(--bg-app); }

/* 启动屏 */
.boot-overlay { position: fixed; inset: 0; z-index: 200; background: radial-gradient(1200px 800px at 30% 20%, #1d6b46, #0b2e20 70%); display: flex; align-items: center; justify-content: center; }
.boot-card { width: 560px; max-width: 90vw; text-align: center; color: #eaf6ee; }
.boot-mark { display: flex; justify-content: center; margin-bottom: 18px; animation: fadeUp .5s ease both; }
.boot-card h1 { font-size: 24px; margin: 0 0 10px; font-weight: 800; letter-spacing: 1px; }
.boot-card p { font-size: 13px; color: #a9d3bc; margin: 0 0 26px; }
.boot-bar { height: 8px; border-radius: 999px; background: rgba(255,255,255,.14); overflow: hidden; }
.boot-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #7fc99b, #f59e0b); transition: width .25s ease; }
.boot-label { margin-top: 12px; font-size: 12px; color: #bfe0cd; font-variant-numeric: tabular-nums; }

/* 顶栏 */
.topbar {
  flex: none; height: 60px; display: flex; align-items: center; gap: 16px; padding: 0 16px;
  background: linear-gradient(120deg, #0f3d2b 0%, #14532d 55%, #1a6b43 100%);
  color: #fff; box-shadow: 0 2px 12px rgba(8, 30, 21, .35); z-index: 50; position: relative;
}
.brand { display: flex; align-items: center; gap: 11px; flex: none; }
.brand-logo { width: 40px; height: 40px; border-radius: 11px; background: rgba(255,255,255,.12); display: flex; align-items: center; justify-content: center; border: 1px solid rgba(255,255,255,.18); }
.brand-text h1 { margin: 0; font-size: 17px; font-weight: 800; letter-spacing: .5px; white-space: nowrap; }
.brand-text span { font-size: 10.5px; color: rgba(255,255,255,.72); white-space: nowrap; }
.header-controls { margin-left: auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
.seg-mode { display: flex; background: rgba(0,0,0,.22); border: 1px solid rgba(255,255,255,.16); border-radius: 9px; padding: 3px; }
.seg-mode button { border: none; background: none; color: rgba(255,255,255,.82); font-size: 12.5px; font-weight: 600; padding: 6px 12px; border-radius: 7px; cursor: pointer; white-space: nowrap; transition: all .15s; font-family: inherit; }
.seg-mode button.on { background: #fff; color: #14532d; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
.seg-mode.small button { padding: 6px 9px; font-size: 12px; }
.hbtn {
  border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.08); color: #fff;
  font-size: 12.5px; font-weight: 600; padding: 8px 12px; border-radius: 9px; cursor: pointer; white-space: nowrap;
  transition: all .15s; font-family: inherit; display: inline-flex; align-items: center; gap: 5px;
}
.hbtn:hover { background: rgba(255,255,255,.2); }
.hbtn:disabled { opacity: .6; cursor: wait; }
.hbtn.icon { padding: 8px 10px; }
.hbtn.active { background: #f59e0b; border-color: #f59e0b; color: #3b2503; }
.hbtn.scenario { border-color: rgba(248,113,113,.6); color: #fecaca; }
.hbtn.scenario.active { background: #dc2626; border-color: #dc2626; color: #fff; animation: pulseGlow 1.8s infinite; }
.hbtn.primary { background: linear-gradient(135deg, #f59e0b, #d97706); border-color: #f59e0b; color: #fff; box-shadow: 0 3px 10px rgba(217,119,6,.4); }
.hbtn.primary:hover { filter: brightness(1.1); }
.ctrl-divider { width: 1px; height: 22px; background: rgba(255,255,255,.2); flex: none; }

/* 工作区 */
.workspace { flex: 1; min-height: 0; display: flex; position: relative; }
.map-area { flex: 1; min-width: 0; position: relative; display: flex; background: #e7ece9; }
.split-divider { width: 10px; flex: none; background: linear-gradient(180deg, #0f3d2b, #1d6b46); position: relative; display: flex; align-items: center; justify-content: center; z-index: 5; box-shadow: 0 0 8px rgba(0,0,0,.2); }
.divider-tag { writing-mode: vertical-rl; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #fff; background: rgba(0,0,0,.25); border-radius: 6px; padding: 8px 3px; }

.rail { width: 26px; flex: none; border: none; background: #14532d; color: #d7ecdf; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 11px; font-weight: 700; font-family: inherit; z-index: 10; }
.rail span { writing-mode: vertical-rl; letter-spacing: 3px; }
.rail b { font-size: 13px; }
.rail:hover { background: #1b7a4b; color: #fff; }
.rail-right { background: #1d4ed8; }
.rail-right:hover { background: #2f6fed; }

/* 情景横幅 */
.scenario-banner {
  position: absolute; bottom: 46px; left: 50%; transform: translateX(-50%); z-index: 40;
  display: flex; align-items: center; gap: 12px; max-width: calc(100% - 220px);
  background: linear-gradient(135deg, rgba(127, 29, 29, .96), rgba(185, 28, 28, .96));
  color: #fff; border-radius: 12px; padding: 10px 14px; box-shadow: 0 10px 30px rgba(127,29,29,.4);
  border: 1px solid rgba(255,255,255,.25);
  animation: bannerIn .32s cubic-bezier(.2,.9,.3,1.15) both;
}
@keyframes bannerIn {
  from { opacity: 0; transform: translateX(-50%) translateY(10px); }
  to { opacity: 1; transform: translateX(-50%) translateY(0); }
}
.sb-pulse { width: 12px; height: 12px; border-radius: 50%; background: #fecaca; flex: none; animation: pulseGlow 1.4s infinite; }
.sb-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sb-text b { font-size: 13.5px; }
.sb-text span { font-size: 11px; color: #fde2e2; line-height: 1.45; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sb-btn { border: none; background: #fff; color: #b91c1c; font-weight: 700; font-size: 12px; padding: 7px 12px; border-radius: 8px; cursor: pointer; white-space: nowrap; font-family: inherit; flex: none; }
.sb-btn:hover { background: #fef3c7; }
.sb-x { border: 1px solid rgba(255,255,255,.4); background: transparent; color: #fff; font-size: 11.5px; padding: 7px 10px; border-radius: 8px; cursor: pointer; white-space: nowrap; font-family: inherit; flex: none; }
.sb-x:hover { background: rgba(255,255,255,.15); }

.map-hint {
  position: absolute; left: 50%; transform: translateX(-50%); bottom: 10px; z-index: 15; font-size: 10.5px; color: #42524a;
  background: rgba(255,255,255,.82); padding: 4px 12px; border-radius: 6px; pointer-events: none; max-width: 44%;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* 状态栏 */
.statusbar { flex: none; height: 28px; background: #10291e; color: #9fc3ae; display: flex; align-items: center; gap: 18px; padding: 0 14px; font-size: 11px; z-index: 50; }
.sb-item { white-space: nowrap; }
.sb-item.tech { color: #7fc99b; font-weight: 600; }
.sb-spacer { flex: 1; }

/* Toast */
.toast {
  position: fixed; left: 50%; bottom: 44px; transform: translateX(-50%); z-index: 300;
  display: flex; align-items: center; gap: 9px; background: rgba(17, 34, 27, .94); color: #fff;
  padding: 11px 18px; border-radius: 10px; font-size: 13px; box-shadow: 0 12px 36px rgba(0,0,0,.3); max-width: 80vw;
}
.toast.ok { background: rgba(15, 81, 50, .96); }
.toast.err { background: rgba(153, 27, 27, .96); }
.toast-ico { width: 20px; height: 20px; border-radius: 50%; background: rgba(255,255,255,.2); display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; flex: none; }
.toast-enter-active, .toast-leave-active { transition: all .25s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(-50%) translateY(10px); }

@media (max-width: 1500px) {
  .brand-text span { display: none; }
  .hbtn { padding: 8px 9px; font-size: 12px; }
  .statusbar .sb-item:nth-child(3) { display: none; }
}
</style>
