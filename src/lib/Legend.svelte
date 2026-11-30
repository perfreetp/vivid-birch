<script>
  import { thresholds, network } from './stores.js';
  import { CLASS_DEFS, classifyFactory, countByClass, fmtAcc, hex } from './colors.js';

  $: classify = classifyFactory($thresholds);
  $: counts = countByClass(network.segs, classify);

  function rangeText(i, t) {
    if (i === 0) return `< ${fmtAcc(t[0])}`;
    if (i === 4) return `≥ ${fmtAcc(t[3])}`;
    return `${fmtAcc(t[i - 1])} ~ ${fmtAcc(t[i])}`;
  }
</script>

<div class="legend">
  <div class="cap">图例 · 汇流分级</div>
  {#each [...CLASS_DEFS].reverse() as def}
    {@const i = def.key}
    <div class="row">
      <svg width="34" height="14"><line x1="2" x2="32" y1="7" y2="7" stroke={hex(def.color)} stroke-width={2 + i * 2} stroke-linecap="round" /></svg>
      <span class="lab">{def.label}</span>
      <span class="rng">{rangeText(i, $thresholds)}</span>
      <span class="cnt">{counts[i].toLocaleString()} 条</span>
    </div>
  {/each}
  <div class="note">汇流累积量单位：上游河段条数</div>
</div>

<style>
  .legend {
    position: absolute; left: 12px; bottom: 12px;
    background: rgba(255,255,255,0.92);
    border: 1px solid #c8d2dd; border-radius: 6px;
    padding: 8px 12px; font-size: 12px; color: #22303f;
    box-shadow: 0 2px 8px rgba(20,40,60,0.15);
    pointer-events: none;
  }
  .cap { font-weight: 700; color: #12325b; margin-bottom: 4px; }
  .row { display: flex; align-items: center; gap: 8px; line-height: 1.7; }
  .lab { width: 56px; }
  .rng { color: #5a6a7a; width: 110px; }
  .cnt { color: #8a97a5; }
  .note { color: #9aa7b5; font-size: 11px; margin-top: 4px; }
</style>
