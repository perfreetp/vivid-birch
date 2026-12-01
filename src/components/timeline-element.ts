import { requireContext } from './context';
import { uid } from '../state/schema';
import { snapshotShot } from '../export/packageBuilder';

/**
 * 时间线：固化镜头（带当前光位与雾浓度快照）、试渲关键帧、触发导出。
 * 试渲用 RenderTarget 离屏截图，不打断主循环。
 */
export class TimelineElement extends HTMLElement {
  private shadow!: ShadowRoot;
  private readonly frameUrls = new Map<string, string>();

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        :host { grid-area: timeline; background: var(--panel); display:flex; flex-direction:column; }
        .bar { display:flex; align-items:center; gap:8px; padding: 8px 12px; border-bottom: 1px solid var(--border); }
        .shots { display:flex; gap:10px; padding: 10px 12px; overflow-x:auto; flex:1; }
        .shot { min-width: 170px; background: var(--panel-2); border:1px solid var(--border); border-radius:6px;
          padding:8px; display:flex; flex-direction:column; gap:6px; }
        .shot img { width:100%; height:78px; object-fit: cover; background:#0d1116; border-radius:4px; }
        h3 { margin:0; font-size:12px; color:var(--accent); }
      </style>
      <div class="bar">
        <h3>镜头时间线</h3>
        <button id="snapshot" class="primary">固化当前为镜头</button>
        <button id="render">试渲关键帧</button>
        <span class="muted" id="hint">镜头保存当前相机路径、光位与各层雾浓度</span>
      </div>
      <div class="shots" id="shots"></div>
    `;
    this.shadow.getElementById('snapshot')!.addEventListener('click', () => this.snapshot());
    this.shadow.getElementById('render')!.addEventListener('click', () => this.renderKeyframe());
    const ctx = requireContext(this);
    ctx.store.emitter.on('change', (c) => {
      if (c.paths.some((p) => p.startsWith('shots'))) this.render();
    });
    this.render();
  }

  private snapshot(): void {
    const ctx = requireContext(this);
    const camIds = Object.keys(ctx.store.state.cameras);
    if (camIds.length === 0) {
      ctx.toast('请先在机位面板摆放至少一个机位');
      return;
    }
    const rigId = camIds[0];
    const id = uid('shot');
    const shot = snapshotShot(ctx.store.state, rigId, `镜头 ${Object.keys(ctx.store.state.shots).length + 1}`, id);
    const cmd = ctx.store.dispatch(
      Object.entries(shot).map(([key, value]) => ({ path: `shots.${id}.${key}`, value })),
      { label: 'add-shot' },
    );
    ctx.collab.commit(cmd);
  }

  private async renderKeyframe(): Promise<void> {
    const ctx = requireContext(this);
    const controller = ctx.controller;
    const app = controller?.engineApp;
    const shotIds = Object.keys(ctx.store.state.shots);
    if (!app || shotIds.length === 0) {
      ctx.toast('没有可试渲的镜头');
      return;
    }
    const shotId = shotIds[shotIds.length - 1];
    const cameraEntity = controller.activeCameraEntity;
    const { captureFrame } = await import('../engine/capture');
    const frame = await captureFrame(app, cameraEntity.camera!, 640, 360);
    const ref = uid('kf');
    const blob = new Blob([frame.pngBytes.slice().buffer], { type: 'image/png' });
    const dataUrl = URL.createObjectURL(blob);
    const cmd = ctx.store.dispatch(
      [{ path: `shots.${shotId}.keyframeRefs`, value: [...ctx.store.state.shots[shotId].keyframeRefs, ref] }],
      { label: 'keyframe' },
    );
    ctx.collab.commit(cmd);
    this.frameUrls.set(ref, dataUrl);
    this.render();
  }

  private render(): void {
    const ctx = requireContext(this);
    const host = this.shadow.getElementById('shots')!;
    const urls = this.frameUrls;
    host.innerHTML = Object.values(ctx.store.state.shots)
      .map((shot) => {
        const ref = shot.keyframeRefs[shot.keyframeRefs.length - 1];
        const img = ref && urls?.has(ref) ? `<img src="${urls.get(ref)}" alt="keyframe" />` : '<div class="muted" style="height:78px;display:flex;align-items:center;justify-content:center">未试渲</div>';
        return `<div class="shot"><strong>${shot.name}</strong>${img}
          <span class="muted mono">光位 ${(shot.sun.elevation * 180 / Math.PI).toFixed(0)}°仰 · 雾层 ${Object.keys(shot.fogDensities).length}</span></div>`;
      })
      .join('');
  }
}
