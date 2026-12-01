import type { DocStore } from '../core/store.js';

/**
 * <property-panel>：选中院落/房屋后的属性编辑面板。
 * 功能 8 的开间/进深数值修改入口，触发几何与标注同步、图版局部重排。
 */
export class PropertyPanel extends HTMLElement {
  private store: DocStore | null = null;
  private root!: HTMLDivElement;

  connectedCallback(): void {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: block; font-size: 13px; color: #2b2b2b; }
        .empty { padding: 16px; color: #888; line-height: 1.6; }
        .card { border: 1px solid #d8d2c4; border-radius: 8px; margin-bottom: 12px; overflow: hidden; background: #fff; }
        .card h3 { margin: 0; padding: 8px 12px; background: #efe9db; font-size: 13px; }
        .body { padding: 10px 12px; }
        label { display: block; margin: 8px 0 4px; color: #666; }
        input { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid #c9c2b2; border-radius: 6px; font-size: 13px; }
        input:focus { outline: 2px solid #1565c0; outline-offset: -1px; }
        .row { display: flex; gap: 8px; }
        .row > div { flex: 1; }
        .hint { font-size: 12px; color: #999; margin-top: 8px; line-height: 1.5; }
        .kv { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px dotted #e0dacb; }
        .kv b { font-weight: 600; }
        button { width: 100%; margin-top: 8px; padding: 7px; border: 1px solid #b8b0a0; background: #f7f3ea; border-radius: 6px; cursor: pointer; }
        button:hover { background: #efe9db; }
      </style>
      <div id="root"></div>
    `;
    this.root = this.shadowRoot!.getElementById('root') as HTMLDivElement;
    this.renderEmpty();
  }

  bind(store: DocStore): void {
    this.store = store;
    store.emitter.on('change', () => this.update());
    this.update();
  }

  private renderEmpty(): void {
    this.root.innerHTML = `
      <div class="empty">
        点击图版选中院落，再点击房屋可编辑开间/进深。<br><br>
        拖动图版可移动整个院落组（剖面、尺寸表随动，相邻图版自动让位）。<br><br>
        切换到「纵坡分段」模式后，在村道中心线上拖拽即可拉出分段，坡度值标在对应出入口旁。
      </div>`;
  }

  update(): void {
    if (!this.store) return;
    const selectedId = [...this.store.selected][0];
    const c = selectedId ? this.store.courtyard(selectedId) : undefined;
    if (!c) {
      this.renderEmpty();
      return;
    }
    const m = this.store.metrics(c.id);
    this.root.innerHTML = `
      <div class="card">
        <h3>${c.code} 院落图版</h3>
        <div class="body">
          <div class="kv"><span>院墙段数</span><b>${c.walls.length}</b></div>
          <div class="kv"><span>房屋数</span><b>${c.houses.length}</b></div>
          <div class="kv"><span>踏步数</span><b>${c.steps.length}</b></div>
          <div class="kv"><span>出入口</span><b>${c.entrances.length}</b></div>
          <div class="kv"><span>剖面</span><b>${c.sections.length}</b></div>
          <div class="kv"><span>引线孔洞</span><b>${c.links.filter((l) => l.holesActive).length}/${c.links.length}</b></div>
          <div class="kv"><span>图版尺寸</span><b>${Math.round((m?.width ?? 0) / 1000)}×${Math.round((m?.height ?? 0) / 1000)} m</b></div>
          <div class="kv"><span>手动定位</span><b>${c.manual ? '是' : '自动'}</b></div>
          ${c.manual ? '<button data-action="auto">恢复自动布局</button>' : ''}
        </div>
      </div>
      ${c.houses.map((h, i) => this.houseCard(h.id, h.name, h.bayWidth, h.depth, i)).join('')}
      <div class="hint">
        修改开间/进深后，平面轮廓、关联尺寸文字与剖面标注同步更新，本图版局部重排、相邻图版让位。
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('button[data-action="auto"]').forEach((btn) => {
      btn.addEventListener('click', () => this.store?.resetLayout());
    });
    this.root.querySelectorAll<HTMLInputElement>('input[data-house]').forEach((input) => {
      input.addEventListener('change', () => {
        const houseId = input.dataset.house!;
        const field = input.dataset.field as 'bayWidth' | 'depth' | 'name';
        const value = field === 'name' ? input.value : Number(input.value);
        this.store?.updateHouseDimensions(c.id, houseId, { [field]: value });
      });
    });
  }

  private houseCard(
    houseId: string,
    name: string,
    bay: number,
    depth: number,
    idx: number,
  ): string {
    return `
      <div class="card">
        <h3>房屋 ${idx + 1}</h3>
        <div class="body">
          <label>名称</label>
          <input data-house="${houseId}" data-field="name" value="${name}">
          <div class="row">
            <div>
              <label>开间 (mm)</label>
              <input type="number" step="50" data-house="${houseId}" data-field="bayWidth" value="${bay}">
            </div>
            <div>
              <label>进深 (mm)</label>
              <input type="number" step="50" data-house="${houseId}" data-field="depth" value="${depth}">
            </div>
          </div>
        </div>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'property-panel': PropertyPanel;
  }
}
