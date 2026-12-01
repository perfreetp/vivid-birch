<script setup lang="ts">
import { ref } from 'vue'
import { store, importProtectedAreas, importSpecies, importParams, toast } from '../state/store'

const tab = ref<'pa' | 'species' | 'params' | 'habitat'>('pa')
const paText = ref('')
const spText = ref('')
const paramText = ref('')
const replacePa = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const pendingKind = ref<'pa' | 'species' | 'params'>('pa')

function close() { store.importOpen = false }

function pickFile(kind: 'pa' | 'species' | 'params') {
  pendingKind.value = kind
  fileInput.value?.click()
}

function onFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  const reader = new FileReader()
  reader.onload = () => {
    const text = String(reader.result ?? '')
    if (pendingKind.value === 'pa') paText.value = text
    else if (pendingKind.value === 'species') spText.value = text
    else paramText.value = text
    toast(`已读取文件 ${f.name}，点击「解析并导入」`, 'info')
  }
  reader.readAsText(f, 'utf-8')
  ;(e.target as HTMLInputElement).value = ''
}

function parseJsonLoose(text: string) {
  try { return JSON.parse(text) } catch {
    // 尝试截取首个 { 或 [
    const a = text.indexOf('{'); const b = text.indexOf('[')
    const start = a < 0 ? b : b < 0 ? a : Math.min(a, b)
    const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1))
    throw new Error('JSON 解析失败')
  }
}

function doImportPa() {
  try {
    const data = parseJsonLoose(paText.value)
    const features = data.type === 'FeatureCollection' ? data.features : data.type === 'Feature' ? [data] : Array.isArray(data) ? data : data.features || []
    importProtectedAreas(features, { replace: replacePa.value })
    if (!replacePa.value) { /* 保留内置数据 */ }
    close()
  } catch (err: any) { toast('保护地边界解析失败：' + err.message, 'err') }
}

function parseCsv(text: string) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean)
  const head = lines[0].split(',').map((h) => h.trim().toLowerCase())
  const rows: any[] = []
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',').map((c) => c.trim())
    const row: any = {}
    head.forEach((h, j) => { row[h] = cells[j] })
    rows.push(row)
  }
  return rows
}

function doImportSpecies() {
  try {
    let rows: any[]
    const t = spText.value.trim()
    if (t.startsWith('[') || t.startsWith('{')) {
      const data = parseJsonLoose(t)
      rows = Array.isArray(data) ? data : data.features?.map((f: any) => ({ ...f.properties, ...(f.geometry ? { lng: f.geometry.coordinates?.[0], lat: f.geometry.coordinates?.[1] } : {}) })) ?? []
    } else {
      rows = parseCsv(t)
    }
    const norm = rows.map((r) => ({
      species: r.species || r.name || r.物种,
      group: r.group || r.类群 || 'bird',
      lng: r.lng != null ? Number(r.lng) : r.经度 != null ? Number(r.经度) : undefined,
      lat: r.lat != null ? Number(r.lat) : r.纬度 != null ? Number(r.纬度) : undefined,
      x: r.x != null ? Number(r.x) : r.x_km != null ? Number(r.x_km) : undefined,
      y: r.y != null ? Number(r.y) : r.y_km != null ? Number(r.y_km) : undefined
    }))
    importSpecies(norm)
    close()
  } catch (err: any) { toast('物种点位解析失败：' + err.message, 'err') }
}

function doImportParams() {
  try {
    importParams(parseJsonLoose(paramText.value))
    close()
  } catch (err: any) { toast('参数文件解析失败：' + err.message, 'err') }
}

function download(name: string, content: string, type = 'application/json') {
  const blob = new Blob([content], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

function templatePa() {
  const geo = {
    type: 'FeatureCollection',
    name: '林业部门保护地边界（示例模板，经纬度坐标将自动配准到规划区）',
    features: [{
      type: 'Feature',
      properties: { id: 'BH-DEMO-001', name: '示例生态保护地', level: '省级', type: '自然保护区' },
      geometry: { type: 'Polygon', coordinates: [[[110.35, 30.32], [110.52, 30.38], [110.66, 30.30], [110.60, 30.18], [110.42, 30.15], [110.35, 30.32]]] }
    }]
  }
  download('保护地边界模板.geojson', JSON.stringify(geo, null, 2))
}
function templateSpecies() {
  download('物种点位模板.csv', 'species,group,lng,lat\n红腹锦鸡,bird,110.45,30.28\n林麝,mammal,110.52,30.35\n黑斑蛙,amphibian,110.38,30.22\n南方红豆杉,plant,110.60,30.31\n', 'text/csv')
}
function templateParams() {
  download('阻力赋值参数模板.json', JSON.stringify({
    thresholds: [14, 28, 42, 56, 70, 84],
    habitatCost: { forest_evergreen: 6, forest_mixed: 12, wetland: 16, shrub: 26, grass: 38, farmland: 52, water: 62, built: 88 }
  }, null, 2))
}

const habitatDoc = `遥感解译生境类型以斑块矢量（Polygon）或栅格分类图导入：
1. 矢量：每个斑块一个 Feature，properties.habitat 取值：
   forest_evergreen（常绿阔叶林）/ forest_mixed（针阔混交林）/ shrub（灌丛）/
   grass（草地）/ wetland（湿地草甸）/ water（河流水面）/ farmland（耕地）/ built（建设用地）。
2. 系统已按上述八类生境生成约 2.6 万个一般斑块与 26 个源斑块演示数据；
   导入真实生境斑块后可通过右侧列表筛选与图上联动核对。
3. 阻力赋值参数支持 JSON 导入（thresholds 为 6 个分级阈值，habitatCost 为八类地物阻力值 0–100）。`
</script>

<template>
  <div v-if="store.importOpen" class="modal-mask" @click.self="close">
    <div class="dialog">
      <div class="dialog-head">
        <div>
          <h2>导入规划基础数据</h2>
          <p>林业保护地边界 · 遥感生境类型 · 物种点位 · 阻力赋值参数</p>
        </div>
        <button class="modal-x" @click="close">×</button>
      </div>

      <div class="dlg-tabs">
        <button :class="{ on: tab === 'pa' }" @click="tab = 'pa'">保护地边界</button>
        <button :class="{ on: tab === 'species' }" @click="tab = 'species'">物种点位</button>
        <button :class="{ on: tab === 'params' }" @click="tab = 'params'">阻力参数</button>
        <button :class="{ on: tab === 'habitat' }" @click="tab = 'habitat'">生境类型说明</button>
      </div>

      <div class="dlg-body">
        <template v-if="tab === 'pa'">
          <p class="dlg-tip">支持 GeoJSON FeatureCollection（Polygon）。经纬度坐标会自动仿射配准到 120×90 km 规划区；也支持本地公里坐标环。</p>
          <textarea v-model="paText" class="dlg-area" placeholder='粘贴 GeoJSON，例如 {"type":"FeatureCollection","features":[{"type":"Feature","properties":{"id":"BH-001","name":"…"},"geometry":{"type":"Polygon","coordinates":[[[x,y],…]]}}]}'></textarea>
          <label class="check-line"><input type="checkbox" v-model="replacePa" /> 替换现有保护地边界（默认追加）</label>
          <div class="dlg-actions">
            <button class="btn ghost" @click="pickFile('pa')">选择 .geojson / .json 文件</button>
            <button class="btn ghost" @click="templatePa">下载模板</button>
            <button class="btn primary" @click="doImportPa">解析并导入</button>
          </div>
        </template>

        <template v-else-if="tab === 'species'">
          <p class="dlg-tip">支持 CSV（表头 species,group,lng,lat）或 JSON 数组 / GeoJSON 点要素；group 可取 bird / mammal / amphibian / plant。</p>
          <textarea v-model="spText" class="dlg-area" placeholder="species,group,lng,lat&#10;红腹锦鸡,bird,110.45,30.28"></textarea>
          <div class="dlg-actions">
            <button class="btn ghost" @click="pickFile('species')">选择 .csv / .json 文件</button>
            <button class="btn ghost" @click="templateSpecies">下载模板</button>
            <button class="btn primary" @click="doImportSpecies">解析并导入</button>
          </div>
        </template>

        <template v-else-if="tab === 'params'">
          <p class="dlg-tip">导入七级分级阈值与八类生境阻力赋值，导入后立即重算当前方案阻力面。</p>
          <textarea v-model="paramText" class="dlg-area" placeholder='{"thresholds":[14,28,42,56,70,84],"habitatCost":{"forest_evergreen":6,…}}'></textarea>
          <div class="dlg-actions">
            <button class="btn ghost" @click="pickFile('params')">选择 .json 文件</button>
            <button class="btn ghost" @click="templateParams">下载模板</button>
            <button class="btn primary" @click="doImportParams">解析并应用</button>
          </div>
        </template>

        <template v-else>
          <pre class="habitat-doc">{{ habitatDoc }}</pre>
          <div class="dlg-actions">
            <button class="btn primary" @click="close">我知道了</button>
          </div>
        </template>
      </div>

      <input ref="fileInput" type="file" accept=".json,.geojson,.csv,.txt" style="display:none" @change="onFile" />
    </div>
  </div>
</template>

<style scoped>
.modal-mask { position: fixed; inset: 0; background: rgba(10, 26, 20, .48); z-index: 100; display: flex; align-items: center; justify-content: center; padding: 24px; }
.dialog { width: 720px; max-width: 100%; max-height: 88vh; background: #fff; border-radius: 16px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 30px 80px rgba(0,0,0,.35); }
.dialog-head { display: flex; justify-content: space-between; align-items: flex-start; padding: 18px 22px 14px; background: linear-gradient(135deg, #14532d, #1d6b46); color: #fff; }
.dialog-head h2 { margin: 0; font-size: 18px; }
.dialog-head p { margin: 4px 0 0; font-size: 12px; opacity: .85; }
.modal-x { background: rgba(255,255,255,.15); border: none; color: #fff; width: 32px; height: 32px; border-radius: 8px; font-size: 20px; cursor: pointer; }
.modal-x:hover { background: rgba(255,255,255,.3); }
.dlg-tabs { display: flex; border-bottom: 1px solid #e2e8e4; padding: 0 12px; background: #f7f9f8; }
.dlg-tabs button { border: none; background: none; padding: 12px 16px; font-size: 13px; font-weight: 600; color: #5b6b62; cursor: pointer; border-bottom: 3px solid transparent; font-family: inherit; }
.dlg-tabs button.on { color: #0f5132; border-bottom-color: #1b7a4b; }
.dlg-body { padding: 18px 22px 22px; overflow-y: auto; }
.dlg-tip { font-size: 12px; color: #5b6b62; line-height: 1.7; margin: 0 0 10px; }
.dlg-area { width: 100%; box-sizing: border-box; height: 220px; border: 1px solid #d7dee9; border-radius: 10px; padding: 12px; font-family: Consolas, 'Courier New', monospace; font-size: 12px; line-height: 1.6; color: #1f2d28; resize: vertical; }
.dlg-area:focus { outline: none; border-color: #1b7a4b; box-shadow: 0 0 0 3px rgba(27,122,75,.12); }
.check-line { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: #33443c; margin: 10px 0; cursor: pointer; }
.dlg-actions { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; }
.btn { border-radius: 9px; border: 1px solid transparent; cursor: pointer; font-size: 13px; font-weight: 600; padding: 9px 16px; font-family: inherit; }
.btn.primary { background: linear-gradient(135deg, #1b7a4b, #0f5132); color: #fff; }
.btn.primary:hover { filter: brightness(1.08); }
.btn.ghost { background: #fff; border-color: #cfd9d2; color: #14532d; }
.btn.ghost:hover { background: #eef5f0; }
.habitat-doc { white-space: pre-wrap; font-size: 12.5px; line-height: 1.9; color: #33443c; background: #f7f9f8; border: 1px solid #e2e8e4; border-radius: 10px; padding: 14px; font-family: inherit; margin: 0; }
</style>
