import { requireContext } from './context';
import { DELETE_TOKEN, uid, type VegetationBucketParams } from '../state/schema';
import type { SlopeZone } from '../domain/analytics/slope';

const SPECIES: Array<{ id: string; label: string }> = [
  { id: 'pine', label: '针叶树' },
  { id: 'shrub', label: '灌木' },
  { id: 'grass', label: '草簇' },
];

/** 植被面板：按坡位带 × 物种撒播实例化桶；重撒才重建静态缓冲。 */
export class VegetationPanel extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .row { display:flex; gap:6px; }
        .row > * { flex:1; }
        .bucket { font-size: 12px; padding: 4px 0; color: var(--muted); display:flex; justify-content:space-between; }
      </style>
      <div class="panel-section">
        <h3>基础植被撒播</h3>
        <label>物种</label>
        <select id="species">${SPECIES.map((s) => `<option value="${s.id}">${s.label}</option>`).join('')}</select>
        <label>坡位带</label>
        <select id="zone">
          <option value="crest">脊线带</option>
          <option value="slope" selected>谷坡带</option>
          <option value="valleyFloor">谷底带</option>
        </select>
        <label>数量 <span class="mono" id="count-val"></span></label>
        <input type="range" id="count" min="200" max="4000" step="100" value="1500" />
        <div class="row" style="margin-top:8px">
          <button id="scatter" class="primary">撒播一版</button>
          <button id="clear">清空</button>
        </div>
        <div id="buckets" style="margin-top:10px"></div>
      </div>
    `;
    const count = this.shadow.getElementById('count') as HTMLInputElement;
    const countVal = this.shadow.getElementById('count-val')!;
    count.addEventListener('input', () => (countVal.textContent = count.value));
    countVal.textContent = count.value;
    this.shadow.getElementById('scatter')!.addEventListener('click', () => this.scatter());
    this.shadow.getElementById('clear')!.addEventListener('click', () => this.clearAll());
    const ctx = requireContext(this);
    ctx.store.emitter.on('change', (c) => {
      if (c.paths.some((p) => p.startsWith('vegetation'))) this.renderBuckets();
    });
    this.renderBuckets();
  }

  private scatter(): void {
    const ctx = requireContext(this);
    const id = uid('veg');
    const params: VegetationBucketParams = {
      id,
      speciesId: (this.shadow.getElementById('species') as HTMLSelectElement).value,
      zone: (this.shadow.getElementById('zone') as HTMLSelectElement).value as SlopeZone,
      seed: Math.floor(Math.random() * 1e9),
      count: Number((this.shadow.getElementById('count') as HTMLInputElement).value),
      slopeRange: [0.05, 1.1],
      scaleRange: [0.7, 1.6],
      castShadows: true,
    };
    const cmd = ctx.store.dispatch(
      Object.entries(params).map(([key, value]) => ({ path: `vegetation.${id}.${key}`, value })),
      { label: 'scatter-vegetation' },
    );
    ctx.collab.commit(cmd);
  }

  private clearAll(): void {
    const ctx = requireContext(this);
    const ids = Object.keys(ctx.store.state.vegetation);
    if (ids.length === 0) return;
    const cmd = ctx.store.dispatch(
      ids.map((id) => ({ path: `vegetation.${id}`, value: DELETE_TOKEN })),
      { label: 'clear-vegetation' },
    );
    ctx.collab.commit(cmd);
  }

  private renderBuckets(): void {
    const ctx = requireContext(this);
    const host = this.shadow.getElementById('buckets')!;
    const buckets = Object.values(ctx.store.state.vegetation);
    host.innerHTML = buckets
      .map((b) => `<div class="bucket"><span>${b.speciesId} · ${b.zone}</span><span class="mono">${b.count}</span></div>`)
      .join('');
  }
}
