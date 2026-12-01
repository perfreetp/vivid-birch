import { requireContext } from './context';

/** 太阳参数面板：方位角/高度角/强度/颜色/阴影/光束，提交即广播，拖拽互不冲掉。 */
export class SunPanel extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        :host { display: block; }
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .row { display:flex; gap:8px; }
        .row > * { flex: 1; }
      </style>
      <div class="panel-section">
        <h3>太阳光位</h3>
        <label>方位角 <span class="mono" id="az-val"></span></label>
        <input type="range" id="az" min="0" max="6.2832" step="0.01" />
        <label>高度角 <span class="mono" id="el-val"></span></label>
        <input type="range" id="el" min="0.04" max="1.4" step="0.01" />
        <label>强度 <span class="mono" id="int-val"></span></label>
        <input type="range" id="intensity" min="0.2" max="8" step="0.1" />
        <div class="row">
          <div><label>阴影</label><select id="shadows"><option value="true">开</option><option value="false">关</option></select></div>
          <div><label>体积光束</label><select id="shaft"><option value="true">开</option><option value="false">关</option></select></div>
        </div>
      </div>
    `;
    this.bind();
    this.render();
    const ctx = requireContext(this);
    ctx.store.emitter.on('change', (c) => {
      if (c.paths.some((p) => p.startsWith('sun'))) this.render();
    });
  }

  private bind(): void {
    const ctx = requireContext(this);
    const commit = (writes: Array<{ path: string; value: unknown }>, label: string) => {
      const cmd = ctx.store.dispatch(writes, { label, coalesceKey: label });
      ctx.collab.commit(cmd);
    };
    this.shadow.getElementById('az')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      commit([{ path: 'sun.azimuth', value: v }], 'sun-azimuth');
    });
    this.shadow.getElementById('el')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      commit([{ path: 'sun.elevation', value: v }], 'sun-elevation');
    });
    this.shadow.getElementById('intensity')!.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      commit([{ path: 'sun.intensity', value: v }], 'sun-intensity');
    });
    this.shadow.getElementById('shadows')!.addEventListener('change', (e) => {
      commit([{ path: 'sun.castShadows', value: (e.target as HTMLSelectElement).value === 'true' }], 'sun-shadows');
    });
    this.shadow.getElementById('shaft')!.addEventListener('change', (e) => {
      commit([{ path: 'sun.shaftEnabled', value: (e.target as HTMLSelectElement).value === 'true' }], 'sun-shaft');
    });
  }

  private render(): void {
    const sun = requireContext(this).store.state.sun;
    const set = (id: string, value: string) => {
      const el = this.shadow.getElementById(id) as HTMLInputElement | null;
      if (el && document.activeElement !== el) el.value = value;
    };
    set('az', String(sun.azimuth));
    set('el', String(sun.elevation));
    set('intensity', String(sun.intensity));
    (this.shadow.getElementById('shadows') as HTMLSelectElement).value = String(sun.castShadows);
    (this.shadow.getElementById('shaft') as HTMLSelectElement).value = String(sun.shaftEnabled);
    this.shadow.getElementById('az-val')!.textContent = `${(sun.azimuth * 180 / Math.PI).toFixed(0)}°`;
    this.shadow.getElementById('el-val')!.textContent = `${(sun.elevation * 180 / Math.PI).toFixed(0)}°`;
    this.shadow.getElementById('int-val')!.textContent = sun.intensity.toFixed(1);
  }
}
