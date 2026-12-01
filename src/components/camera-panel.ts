import { requireContext } from './context';
import { uid, type CameraRig } from '../state/schema';

/** 机位面板：新增/选择机位、FOV、焦点与运动方向；激活机位供视口接管与试渲。 */
export class CameraPanel extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .item { padding: 6px 8px; border: 1px solid var(--border); border-radius: 4px; margin-bottom: 6px;
          cursor: pointer; display:flex; justify-content:space-between; align-items:center; }
        .item.active { border-color: var(--accent-2); background: rgba(90,169,230,0.12); }
        button { padding: 3px 8px; font-size: 12px; }
      </style>
      <div class="panel-section">
        <h3>分镜机位</h3>
        <button id="add" class="primary" style="width:100%">＋ 摆放机位（默认谷口）</button>
        <div id="list" style="margin-top:10px"></div>
        <label>视野 FOV（度）</label>
        <input type="range" id="fov" min="24" max="90" step="1" />
      </div>
    `;
    const ctx = requireContext(this);
    this.shadow.getElementById('add')!.addEventListener('click', () => this.addCamera());
    this.shadow.getElementById('fov')!.addEventListener('input', (e) => {
      const id = this.activeId;
      if (!id) return;
      const cmd = ctx.store.dispatch([{ path: `cameras.${id}.fov`, value: Number((e.target as HTMLInputElement).value) }], {
        label: 'camera-fov',
      });
      ctx.collab.commit(cmd);
    });
    ctx.store.emitter.on('change', (c) => {
      if (c.paths.some((p) => p.startsWith('cameras'))) this.render();
    });
    this.render();
  }

  private activeId: string | null = null;

  private addCamera(): void {
    const ctx = requireContext(this);
    const id = uid('cam');
    const hf = ctx.controller?.heightField;
    const x = 0;
    const z = (hf?.bounds.minZ ?? -180) * 0.7;
    const y = hf ? hf.height(x, z) + 6 : 20;
    const rig: CameraRig = {
      id,
      name: `机位 ${Object.keys(ctx.store.state.cameras).length + 1}`,
      position: [x, y, z],
      orientation: [0, 0, 0, 1],
      fov: 45,
      moveDirection: [0, 0, 1],
      focusTarget: [0, hf ? hf.height(0, 0) + 4 : 6, 0],
      snapLock: null,
    };
    const cmd = ctx.store.dispatch(
      Object.entries(rig).map(([key, value]) => ({ path: `cameras.${id}.${key}`, value })),
      { label: 'add-camera' },
    );
    ctx.collab.commit(cmd);
    this.select(id);
  }

  private select(id: string): void {
    this.activeId = id;
    requireContext(this).controller?.setActiveCamera(id);
    this.render();
  }

  private render(): void {
    const ctx = requireContext(this);
    const list = this.shadow.getElementById('list')!;
    list.innerHTML = '';
    const cams = Object.values(ctx.store.state.cameras);
    for (const cam of cams) {
      const item = document.createElement('div');
      item.className = `item${this.activeId === cam.id ? ' active' : ''}`;
      item.innerHTML = `<span>${cam.name}</span><span class="muted mono">${cam.snapLock ? '吸附' : '自由'}</span>`;
      item.addEventListener('click', () => this.select(cam.id));
      list.appendChild(item);
    }
    const fov = this.activeId ? ctx.store.state.cameras[this.activeId]?.fov : 45;
    (this.shadow.getElementById('fov') as HTMLInputElement).value = String(fov ?? 45);
  }
}
