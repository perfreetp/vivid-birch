import { requireContext } from './context';
import type { SnapResult } from '../domain/snapping/snap';

/**
 * 视口组件：承载 PlayCanvas canvas，管理 SceneController 的创建/销毁生命周期。
 * 断连时完整销毁引擎与 GL 上下文；重连走完整 bootstrap（不重用已销毁的 app）。
 */
export class ViewportElement extends HTMLElement {
  private canvas: HTMLCanvasElement | null = null;
  private status: HTMLDivElement | null = null;
  private snapBadge: HTMLDivElement | null = null;
  private initPromise: Promise<void> | null = null;

  connectedCallback(): void {
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { display: block; position: relative; grid-area: viewport; background: #0d1116; overflow: hidden; }
        canvas { width: 100%; height: 100%; display: block; touch-action: none; }
        .status { position: absolute; top: 8px; left: 8px; background: rgba(0,0,0,0.55); padding: 4px 10px;
          border-radius: 4px; font-size: 12px; color: #cfe0f0; pointer-events: none; }
        .snap { position: absolute; bottom: 10px; left: 10px; background: rgba(216,163,79,0.92); color: #1a1408;
          padding: 4px 10px; border-radius: 4px; font-weight: 600; display: none; }
        .snap.on { display: block; }
        .hint { position: absolute; right: 10px; bottom: 10px; color: #8fa3b5; font-size: 11px; }
      </style>
      <div class="status" part="status">引擎初始化中…</div>
      <div class="snap" part="snap"></div>
      <div class="hint">拖拽模式由工具栏切换 · 滚轮暂由轨道相机预留</div>
    `;
    this.canvas = document.createElement('canvas');
    shadow.prepend(this.canvas);
    this.status = shadow.querySelector('.status');
    this.snapBadge = shadow.querySelector('.snap');
    this.initPromise = this.boot();
  }

  private async boot(): Promise<void> {
    const ctx = requireContext(this);
    try {
      const { SceneController } = await import('../engine/SceneController');
      const controller = await SceneController.create(ctx.store, this.canvas!, {
        onStats: (stats) => {
          if (this.status) {
            this.status.textContent = `帧时 ${stats.frameMs.toFixed(2)} ms · draw calls ${stats.drawCalls}`;
          }
        },
        onSnap: (snap: SnapResult | null) => this.renderSnap(snap),
      });
      ctx.controller = controller;
      if (this.status) this.status.textContent = '就绪 · WebGPU/WebGL2';
      window.addEventListener('resize', this.onResize);
    } catch (err) {
      if (this.status) this.status.textContent = `引擎启动失败：${(err as Error).message}`;
    }
  }

  private renderSnap(snap: SnapResult | null): void {
    if (!this.snapBadge) return;
    if (snap?.snapped && snap.target) {
      const label =
        snap.target.kind === 'rig'
          ? `吸附机位：${snap.target.meta?.rigName ?? snap.target.id}`
          : `吸附等高线：${snap.target.meta?.elevation?.toFixed(1) ?? ''} m`;
      this.snapBadge.textContent = label;
      this.snapBadge.classList.add('on');
    } else {
      this.snapBadge.classList.remove('on');
    }
  }

  private onResize = (): void => {
    const ctx = requireContext(this);
    ctx.controller?.resize();
  };

  disconnectedCallback(): void {
    window.removeEventListener('resize', this.onResize);
    const ctx = requireContext(this);
    ctx.controller?.destroy();
  }

  get ready(): Promise<void> {
    return this.initPromise ?? Promise.resolve();
  }
}
