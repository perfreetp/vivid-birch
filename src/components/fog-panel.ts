import { requireContext } from './context';
import { DELETE_TOKEN, uid, type FogLayer } from '../state/schema';

/** 雾层面板：增删雾层、逐层独立调浓度（合成师与总监的雾编辑走字段级 LWW）。 */
export class FogPanel extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .layer { background: var(--panel-2); border: 1px solid var(--border); border-radius: 5px;
          padding: 8px; margin-bottom: 8px; }
        .layer header { display:flex; justify-content: space-between; align-items:center; }
        .name { font-weight: 600; }
        input[type=range] { width: 100%; }
        button { padding: 3px 8px; font-size: 12px; }
      </style>
      <div class="panel-section">
        <h3>体积雾分层</h3>
        <button id="add" class="primary" style="width:100%">＋ 新增雾层</button>
        <div id="layers" style="margin-top:10px"></div>
      </div>
    `;
    this.shadow.getElementById('add')!.addEventListener('click', () => this.addLayer());
    const ctx = requireContext(this);
    ctx.store.emitter.on('change', (c) => {
      if (c.paths.some((p) => p.startsWith('fogLayers'))) this.render();
    });
    this.render();
  }

  private addLayer(): void {
    const ctx = requireContext(this);
    const id = uid('fog');
    const order = Object.keys(ctx.store.state.fogLayers).length;
    const layer: FogLayer = {
      id,
      name: `雾层 ${order + 1}`,
      order,
      band: { bottom: 2, top: 14 + order * 6 },
      horizontalBounds: { cx: 0, cz: 0, rx: 90, rz: 90 },
      density: 0.25,
      color: [0.82, 0.88, 0.94],
      conformToTerrain: true,
    };
    const cmd = ctx.store.dispatch(
      Object.entries(layer).map(([key, value]) => ({ path: `fogLayers.${id}.${key}`, value })),
      { label: 'add-fog-layer' },
    );
    ctx.collab.commit(cmd);
  }

  private render(): void {
    const ctx = requireContext(this);
    const host = this.shadow.getElementById('layers')!;
    host.innerHTML = '';
    const layers = Object.values(ctx.store.state.fogLayers).sort((a, b) => a.order - b.order);
    for (const layer of layers) {
      const card = document.createElement('div');
      card.className = 'layer';
      card.innerHTML = `
        <header><span class="name">${layer.name} <span class="muted">#${layer.order}</span></span>
        <button data-del="${layer.id}">删除</button></header>
        <label>密度 <span class="mono">${layer.density.toFixed(2)}</span></label>
        <input type="range" min="0.02" max="1" step="0.01" value="${layer.density}" data-density="${layer.id}" />
        <label>顶层高度 ${layer.band.top.toFixed(0)} m</label>
        <input type="range" min="4" max="80" step="1" value="${layer.band.top}" data-top="${layer.id}" />
      `;
      host.appendChild(card);
    }
    host.querySelectorAll<HTMLInputElement>('[data-density]').forEach((input) => {
      input.addEventListener('input', () => {
        const id = input.dataset.density!;
        const cmd = ctx.store.dispatch([{ path: `fogLayers.${id}.density`, value: Number(input.value) }], {
          label: 'fog-density',
          coalesceKey: `fog-density-${id}`,
        });
        ctx.collab.commit(cmd);
      });
    });
    host.querySelectorAll<HTMLInputElement>('[data-top]').forEach((input) => {
      input.addEventListener('change', () => {
        const id = input.dataset.top!;
        const cmd = ctx.store.dispatch([{ path: `fogLayers.${id}.band.top`, value: Number(input.value) }], {
          label: 'fog-band',
        });
        ctx.collab.commit(cmd);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.del!;
        const cmd = ctx.store.dispatch([{ path: `fogLayers.${id}`, value: DELETE_TOKEN }], {
          label: 'delete-fog-layer',
        });
        ctx.collab.commit(cmd);
      });
    });
  }
}
