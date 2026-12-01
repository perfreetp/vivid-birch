import type { ToolMode } from '../render/scene.js';

/**
 * <tool-bar>：顶部工具栏。
 * 导入/保存/打开/导出、模式切换、缩放、坡度参数等命令通过自定义事件上报给 app。
 */
export class ToolBar extends HTMLElement {
  private slopeGrade = 3;

  connectedCallback(): void {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: #2f3b46; color: #eee; flex-wrap: wrap; }
        button, label.btn {
          border: 1px solid #4a5866; background: #3d4b58; color: #f2f2f2;
          padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 13px; white-space: nowrap;
        }
        button:hover, label.btn:hover { background: #4d5d6d; }
        button.active { background: #1565c0; border-color: #1e88e5; }
        .sep { width: 1px; height: 22px; background: #4a5866; margin: 0 4px; }
        .title { font-weight: 700; margin-right: 8px; font-size: 14px; }
        input[type="number"] { width: 70px; padding: 5px 6px; border-radius: 6px; border: 1px solid #4a5866; background: #26313b; color: #eee; }
        .grade-box { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #cdd6df; }
        input[type="file"] { display: none; }
        .spacer { flex: 1; }
      </style>
      <span class="title">沟谷村落测绘图版编排</span>
      <label class="btn">导入测绘数据<input id="import" type="file" accept=".json,application/json"></label>
      <button id="sample">载入示例</button>
      <div class="sep"></div>
      <button id="mode-select" class="active">选择/拖动</button>
      <button id="mode-slope">纵坡分段</button>
      <span class="grade-box">坡度%<input id="grade" type="number" step="0.1" value="3"></span>
      <div class="sep"></div>
      <button id="zoom-in">放大</button>
      <button id="zoom-out">缩小</button>
      <button id="fit">适应窗口</button>
      <div class="spacer"></div>
      <button id="save">保存成果(JSON)</button>
      <button id="open">打开成果</button>
      <button id="export-svg">导出SVG</button>
      <input id="open-file" type="file" accept=".json,application/json">
    `;
    this.bind();
  }

  private fire(name: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private setMode(mode: ToolMode): void {
    this.shadowRoot!.getElementById('mode-select')?.classList.toggle('active', mode === 'select');
    this.shadowRoot!.getElementById('mode-slope')?.classList.toggle('active', mode === 'slope');
    this.fire('mode-change', { mode });
  }

  private bind(): void {
    const $ = (id: string) => this.shadowRoot!.getElementById(id)!;
    $('import').addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) this.fire('import-file', { file });
    });
    $('sample').addEventListener('click', () => this.fire('load-sample'));
    $('mode-select').addEventListener('click', () => this.setMode('select'));
    $('mode-slope').addEventListener('click', () => this.setMode('slope'));
    $('grade').addEventListener('input', (e) => {
      this.slopeGrade = Number((e.target as HTMLInputElement).value);
      this.fire('grade-change', { grade: this.slopeGrade });
    });
    $('zoom-in').addEventListener('click', () => this.fire('zoom', { factor: 1.25 }));
    $('zoom-out').addEventListener('click', () => this.fire('zoom', { factor: 0.8 }));
    $('fit').addEventListener('click', () => this.fire('fit'));
    $('save').addEventListener('click', () => this.fire('save'));
    $('export-svg').addEventListener('click', () => this.fire('export-svg'));
    $('open').addEventListener('click', () => $('open-file').click());
    $('open-file').addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) this.fire('open-file', { file });
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'tool-bar': ToolBar;
  }
}
