<script>
  import { selectedId, thresholds, network } from './stores.js';
  import { CLASS_DEFS, classifyFactory, hex, HIGHLIGHT, DANGER } from './colors.js';

  let W = 0, H = 0;
  let center = null, span = null; // 距离（米）视窗，与地图缩放独立
  let lastSel = undefined;
  let dragging = false, dragX = 0;

  const ML = 52, MR = 16, MT = 34, MB = 34;

  $: sel = $selectedId;
  $: prof = sel != null ? buildProfile(sel, $thresholds) : null;
  $: if (prof && sel !== lastSel) {
    lastSel = sel;
    center = prof.total / 2;
    span = prof.total * 1.06;
  }

  function buildProfile(id, th) {
    const segs = network.segs;
    const cls = classifyFactory(th);
    const path = [];
    let cur = id;
    while (cur !== -1 && cur != null) { path.push(cur); cur = segs[cur].down; }
    const inPath = new Set(path);
    const pts = [{ d: 0, z: segs[id].z1 }];
    const ranges = [];
    let d = 0, confluenceD = null;
    for (let i = 0; i < path.length; i++) {
      const s = segs[path[i]];
      const d0 = d;
      d += s.len;
      pts.push({ d, z: s.z0 });
      ranges.push({ id: path[i], d0, d1: d, z0: pts[i].z, z1: s.z0 });
      if (i > 0 && confluenceD == null && cls(s.acc) === 4) confluenceD = d0;
    }
    let zmin = Infinity, zmax = -Infinity;
    for (const p of pts) { if (p.z < zmin) zmin = p.z; if (p.z > zmax) zmax = p.z; }
    const pad = Math.max(2, (zmax - zmin) * 0.08);
    zmin -= pad; zmax += pad;
    const dangersOnPath = network.dangers
      .filter(dg => inPath.has(dg.segId))
      .map(dg => {
        const r = ranges.find(r => r.id === dg.segId);
        return { ...dg, d: (r.d0 + r.d1) / 2, z: (r.z0 + r.z1) / 2 };
      });
    const s0 = segs[id];
    return {
      pts, ranges, total: d, zmin, zmax, confluenceD, dangersOnPath,
      selLen: s0.len,
      name: s0.name || `河段 #${id}`,
      order: s0.order,
      cls: cls(s0.acc),
      acc: s0.acc,
      drop: s0.z1 - s0.z0
    };
  }

  function x(d) { return ML + ((d - (center - span / 2)) / span) * (W - ML - MR); }
  function y(z) { return H - MB - ((z - prof.zmin) / (prof.zmax - prof.zmin)) * (H - MT - MB); }

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  }

  $: linePath = prof && W > 0
    ? prof.pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.d).toFixed(1)},${y(p.z).toFixed(1)}`).join('')
    : '';
  $: xticks = prof && span ? (() => {
    const step = niceStep(span / 4);
    const out = [];
    const d0 = Math.ceil((center - span / 2) / step) * step;
    for (let dd = d0; dd <= center + span / 2; dd += step) out.push(dd);
    return out;
  })() : [];
  $: yticks = prof ? (() => {
    const step = niceStep((prof.zmax - prof.zmin) / 4);
    const out = [];
    for (let z = Math.ceil(prof.zmin / step) * step; z <= prof.zmax; z += step) out.push(z);
    return out;
  })() : [];

  function onWheel(e) {
    if (!prof) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const dCursor = center + ((px - ML) / (W - ML - MR) - 0.5) * span;
    const factor = e.deltaY > 0 ? 1.25 : 0.8;
    span = Math.min(prof.total * 1.2, Math.max(300, span * factor));
    center = dCursor - ((px - ML) / (W - ML - MR) - 0.5) * span;
    clampCenter();
  }
  function clampCenter() {
    const half = span / 2;
    center = Math.min(prof.total - half * 0.2, Math.max(half * 0.2, center));
  }
  function onDown(e) { dragging = true; dragX = e.clientX; }
  function onMove(e) {
    if (!dragging || !prof) return;
    center -= ((e.clientX - dragX) / (W - ML - MR)) * span;
    dragX = e.clientX;
    clampCenter();
  }
  function onUp() { dragging = false; }

  const fmtKm = d => (d / 1000).toFixed(d >= 10000 ? 0 : 1) + 'km';
  const fmtTick = d => d >= 1000 ? Math.round(d / 1000) + 'km' : Math.round(d) + 'm';
</script>

<div class="profile">
  {#if prof}
    <div class="head">
      <div class="title">纵剖面：{prof.name} → 流域出口</div>
      <div class="meta">
        {CLASS_DEFS[prof.cls].label} · Strahler {prof.order} 级 · 汇流累积量 {prof.acc.toLocaleString()}
        · 本段 {fmtKm(prof.selLen)} · 落差 {prof.drop.toFixed(1)}m · 至出口 {fmtKm(prof.total)}
      </div>
    </div>
    <div class="chart" bind:clientWidth={W} bind:clientHeight={H}
         on:wheel|preventDefault={onWheel}
         on:pointerdown={onDown} on:pointermove={onMove} on:pointerup={onUp} on:pointerleave={onUp}>
      {#if W > 0 && center != null}
        <svg width={W} height={H}>
          <!-- 选中河段区间高亮（与左侧地图联动） -->
          <rect x={x(0)} y={MT - 8} width={Math.max(3, x(prof.selLen) - x(0))} height={H - MT - MB + 8}
                fill={hex(HIGHLIGHT)} opacity="0.18" />
          <!-- 网格 -->
          {#each yticks as z}
            <line x1={ML} x2={W - MR} y1={y(z)} y2={y(z)} stroke="#d8dee6" stroke-width="1" />
            <text x={ML - 6} y={y(z) + 4} text-anchor="end" font-size="11" fill="#5a6a7a">{z.toFixed(0)}m</text>
          {/each}
          {#each xticks as d}
            <line x1={x(d)} x2={x(d)} y1={MT - 8} y2={H - MB} stroke="#e6eaef" stroke-width="1" />
            <text x={x(d)} y={H - MB + 16} text-anchor="middle" font-size="11" fill="#5a6a7a">{fmtTick(d)}</text>
          {/each}
          <!-- 剖面线 -->
          <path d={linePath} fill="none" stroke="#2f6fb8" stroke-width="2.5" />
          <!-- 选中河段加粗 -->
          <path d={`M${x(0)},${y(prof.pts[0].z)}L${x(prof.selLen)},${y(prof.pts[1].z)}`}
                fill="none" stroke={hex(HIGHLIGHT)} stroke-width="5" stroke-linecap="round" />
          <!-- 汇入干流位置 -->
          {#if prof.confluenceD != null}
            <line x1={x(prof.confluenceD)} x2={x(prof.confluenceD)} y1={MT - 8} y2={H - MB}
                  stroke="#e65100" stroke-width="2" stroke-dasharray="6 4" />
            <text x={x(prof.confluenceD) + 4} y={MT + 4} font-size="12" fill="#e65100">汇入干流</text>
          {/if}
          <!-- 险工段标记 -->
          {#each prof.dangersOnPath as dg}
            <polygon points={`${x(dg.d)},${y(dg.z) - 16} ${x(dg.d) - 7},${y(dg.z) - 2} ${x(dg.d) + 7},${y(dg.z) - 2}`}
                     fill={hex(DANGER)} stroke="#fff" stroke-width="1" />
            <text x={x(dg.d)} y={y(dg.z) - 22} text-anchor="middle" font-size="11" fill={hex(DANGER)}>{dg.name}</text>
          {/each}
          <!-- 出口 -->
          <text x={x(prof.total)} y={H - MB - 6} text-anchor="end" font-size="11" fill="#5a6a7a">出口</text>
          <!-- 坐标轴 -->
          <line x1={ML} x2={W - MR} y1={H - MB} y2={H - MB} stroke="#8a97a5" stroke-width="1.5" />
          <line x1={ML} x2={ML} y1={MT - 8} y2={H - MB} stroke="#8a97a5" stroke-width="1.5" />
          <text x={ML - 40} y={MT - 16} font-size="11" fill="#5a6a7a">高程/m</text>
        </svg>
      {/if}
      <div class="hint">滚轮缩放 · 拖拽平移（与左图缩放独立，选中联动）</div>
    </div>
  {:else}
    <div class="empty">在左侧地图或险工段列表中选择河段，此处显示其至出口的纵剖面并同步高亮。</div>
  {/if}
</div>

<style>
  .profile { display: flex; flex-direction: column; height: 100%; background: #fbfcfe; border-left: 1px solid #d5dde6; }
  .head { padding: 8px 12px 4px; }
  .title { font-weight: 700; color: #12325b; }
  .meta { color: #5a6a7a; font-size: 12px; margin-top: 2px; }
  .chart { flex: 1; position: relative; cursor: grab; min-height: 0; }
  .chart:active { cursor: grabbing; }
  .hint { position: absolute; right: 10px; bottom: 32px; font-size: 11px; color: #9aa7b5; pointer-events: none; }
  .empty { padding: 24px 16px; color: #7a8a9a; line-height: 1.7; }
</style>
