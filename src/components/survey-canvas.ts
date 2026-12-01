import type { DocStore } from '../core/store.js';
import { PaperScene, type ToolMode } from '../render/scene.js';

/**
 * <survey-canvas>：封装 Paper.js 画布的 Web Component。
 * 负责画布尺寸自适应、场景生命周期与视图/工具命令的对外暴露。
 */
export class SurveyCanvas extends HTMLElement {
  private canvas!: HTMLCanvasElement;
  private scene: PaperScene | null = null;
  private resizeObserver: ResizeObserver | null = null;
  store: DocStore | null = null;

  connectedCallback(): void {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; background: #f0ede6; }
        canvas { display: block; width: 100%; height: 100%; }
      </style>
      <canvas></canvas>
    `;
    this.canvas = this.shadowRoot!.querySelector('canvas')!;
    this.resizeObserver = new ResizeObserver(() => this.scene?.resize());
    this.resizeObserver.observe(this);
  }

  bind(store: DocStore): PaperScene {
    this.store = store;
    this.scene = new PaperScene(this.canvas, store);
    // 等布局完成后同步一次视图尺寸
    requestAnimationFrame(() => this.scene?.resize());
    return this.scene;
  }

  getScene(): PaperScene | null {
    return this.scene;
  }

  setMode(mode: ToolMode): void {
    this.scene?.setMode(mode);
  }

  zoom(factor: number): void {
    this.scene?.setZoom(factor);
  }

  fit(): void {
    this.scene?.fitView();
  }

  exportSVG(): string {
    return this.scene?.exportSVG() ?? '';
  }

  disconnectedCallback(): void {
    this.resizeObserver?.disconnect();
    this.scene?.dispose();
    this.scene = null;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'survey-canvas': SurveyCanvas;
  }
}
