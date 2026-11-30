<script>
  import MapView from './lib/MapView.svelte';
  import ProfileView from './lib/ProfileView.svelte';
  import Legend from './lib/Legend.svelte';
  import { network, thresholds, history, selectedId, viewMode, focusReq, mapCmd, busy, undoThresholds } from './lib/stores.js';
  import { fmtAcc } from './lib/colors.js';

  const SLIDERS = [
    { label: '三级支流起点' },
    { label: '二级支流起点' },
    { label: '一级支流起点' },
    { label: '干流起点' }
  ];
  const LOG_MAX = Math.log10(network.maxAcc);

  let savedForCompare = null;
  let preEdit = null;

  function stashPreEdit() { preEdit = $thresholds.slice(); }
  function commitPreEdit() {
    if (preEdit && preEdit.some((v, i) => v !== $thresholds[i])) {
      history.update(h => [...h.slice(-29), preEdit]);
    }
    preEdit = null;
  }

  function logv(i) { return Math.log10($thresholds[i]); }
  function onSlider(i, e) {
    const v = Math.pow(10, parseFloat(e.target.value));
    const t = $thresholds.slice();
    t[i] = Math.round(v);
    // 保持升序
    for (let k = 1; k < 4; k++) if (t[k] <= t[k - 1]) t[k] = t[k - 1] + 1;
    thresholds.set(t);
  }
  function sliderMin(i) { return i > 0 ? Math.log10($thresholds[i - 1] + 1) : 0; }
  function sliderMax(i) { return i < 3 ? Math.log10(Math.max($thresholds[i + 1] - 1, 2)) : LOG_MAX; }

  function compareDown() {
    const h = $history;
    if (!h.length) return;
    savedForCompare = $thresholds.slice();
    thresholds.set(h[h.length - 1].slice());
  }
  function compareUp() {
    if (savedForCompare) { thresholds.set(savedForCompare); savedForCompare = null; }
  }

  function pickDanger(d) {
    selectedId.set(d.segId);
    const mid = network.segs[d.segId].pts[2];
    focusReq.set({ x: mid.x, y: mid.y, ts: Date.now() });
  }

  $: version = $history.length;
</script>

<div class="app">
  <header>
    <div class="row">
      <span class="title">澜江流域 · 河网汇流分级着色</span>
      <span class="sep"></span>
      <button class:active={$viewMode === 'basin'} on:click={() => viewMode.set('basin')}>全流域视图</button>
      <button class:active={$viewMode === 'danger'} on:click={() => viewMode.set('danger')}>险工段视图</button>
      <span class="sep"></span>
      <button class="ghost" on:click={() => mapCmd.set({ type: 'fit' })}>适应全图</button>
      <button class="ghost" on:click={() => mapCmd.set({ type: 'rotate', deg: -15 })}>↺ 左旋</button>
      <button class="ghost" on:click={() => mapCmd.set({ type: 'rotate', deg: 15 })}>↻ 右旋</button>
      <span class="sep"></span>
      <button class="ghost" disabled={!version} on:click={undoThresholds}>↩ 回退上一版 (v{version})</button>
      <button class="ghost" disabled={!version}
              on:pointerdown={compareDown} on:pointerup={compareUp} on:pointerleave={compareUp}
              title="按住临时显示上一版着色，松开恢复当前版">⇄ 按住对比上一版</button>
      <span class="sep"></span>
      <button on:click={() => mapCmd.set({ type: 'export', kind: '防汛预警底图', version })}>导出 · 防汛办预警底图</button>
      <button on:click={() => mapCmd.set({ type: 'export', kind: '河道整治底图', version })}>导出 · 规划院整治底图</button>
      {#if $busy}<span class="busy">重着色中…</span>{/if}
    </div>
    <div class="row sliders">
      <span class="cap">分级阈值（汇流累积量）：</span>
      {#each SLIDERS as s, i}
        <label class="sl">
          <span>{s.label} ≥ {fmtAcc($thresholds[i])}</span>
          <input type="range" min={sliderMin(i)} max={sliderMax(i)} step="0.01"
                 value={logv(i)}
                 on:focus={stashPreEdit}
                 on:pointerdown={stashPreEdit}
                 on:change={commitPreEdit}
                 on:input={(e) => onSlider(i, e)} />
        </label>
      {/each}
      <span class="cnt">河段 {network.segs.length.toLocaleString()} 条 · 命名河段 {network.runs.length} 条 · 险工段 {network.dangers.length} 处</span>
    </div>
  </header>

  <main>
    {#if $viewMode === 'danger'}
      <aside class="danger-list">
        <div class="cap">险工段（{network.dangers.length}）</div>
        {#each network.dangers as d}
          <div class="dg" class:sel={$selectedId === d.segId} on:click={() => pickDanger(d)}>
            <div class="nm">{d.name}</div>
            <div class="sub">{d.river} · {d.reason}</div>
          </div>
        {/each}
      </aside>
    {/if}

    <div class="mapwrap">
      <MapView />
      <Legend />
    </div>

    {#if $viewMode === 'danger' || $selectedId != null}
      <aside class="prof">
        <ProfileView />
      </aside>
    {/if}
  </main>

  <footer>
    <details>
      <summary>分级说明（Strahler 分级 + 汇流累积量阈值）</summary>
      <div>
        数据：测绘流向栅格与汇流累积量栅格（模拟）已读入，矢量化河段 {network.segs.length.toLocaleString()} 条。
        按 Strahler 分级确定初始级别，再用上方 4 个汇流累积量阈值修正着色分级：干流色最重，一级支流、二级支流、三级支流、支汊逐级变浅。
        点击任一河段可置为醒目色并沿流向补箭头，橙色路径即其汇入干流的去向；分水线附近色阶跳跃时拖动阈值滑杆可整网重着色，
        每次调整记入版本，可"回退上一版"或"按住对比上一版"。险工段视图下左图与右侧纵剖面选中联动、缩放各自独立。
        导出成果含着色图、图例与分级说明，可直接交防汛办作预警底图、交规划院作河道整治底图。
      </div>
    </details>
  </footer>
</div>

<style>
  .app { display: flex; flex-direction: column; height: 100%; }
  header { background: #1f3a5f; color: #dce8f5; padding: 6px 12px; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .row + .row { margin-top: 6px; }
  .title { font-weight: 700; font-size: 15px; color: #fff; }
  .sep { width: 1px; height: 20px; background: rgba(255,255,255,0.25); }
  .busy { color: #ffd54f; font-size: 12px; }
  .sliders { font-size: 12px; }
  .sliders .cap { color: #9fb8d4; }
  .sl { display: flex; align-items: center; gap: 6px; }
  .sl span { width: 130px; text-align: right; color: #cfe0f2; }
  .sl input { width: 130px; }
  .cnt { margin-left: auto; color: #9fb8d4; }

  main { flex: 1; display: flex; min-height: 0; }
  .mapwrap { flex: 1; position: relative; min-width: 0; }
  .prof { width: 400px; min-width: 320px; }

  .danger-list {
    width: 220px; overflow-y: auto; background: #f4f7fb;
    border-right: 1px solid #d5dde6; padding: 8px;
  }
  .danger-list .cap { font-weight: 700; color: #b3202c; margin-bottom: 6px; }
  .dg { padding: 6px 8px; border-radius: 4px; cursor: pointer; border: 1px solid transparent; }
  .dg:hover { background: #e8eef6; }
  .dg.sel { background: #fff3e0; border-color: #ff6d00; }
  .dg .nm { font-weight: 600; color: #22303f; }
  .dg .sub { font-size: 11px; color: #7a8a9a; }

  footer { background: #eef2f7; border-top: 1px solid #d5dde6; padding: 4px 12px; font-size: 12px; color: #4a5a6a; }
  footer summary { cursor: pointer; font-weight: 600; }
  footer details div { padding: 6px 0 8px; line-height: 1.8; }
</style>
