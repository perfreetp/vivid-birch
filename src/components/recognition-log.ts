import type { RecognitionEntry } from '../types.js';

/**
 * <recognition-log>：功能 1 的图层识别结果面板，
 * 展示每个原始图层被归并到院墙/房屋/踏步的情况，unknown 高亮提示。
 */
export class RecognitionLog extends HTMLElement {
  private root!: HTMLDivElement;

  connectedCallback(): void {
    this.attachShadow({ mode: 'open' });
    this.shadowRoot!.innerHTML = `
      <style>
        :host { display: block; font-size: 12px; }
        h3 { margin: 0 0 8px; font-size: 13px; color: #3d4b58; }
        .entry { display: flex; justify-content: space-between; align-items: center; padding: 5px 8px; border-radius: 6px; margin-bottom: 4px; background: #fff; border: 1px solid #e2dccd; }
        .layer { color: #333; font-weight: 600; }
        .tag { padding: 2px 8px; border-radius: 10px; font-size: 11px; }
        .tag-wall { background: #e6e2da; color: #333; }
        .tag-house { background: #dde7f2; color: #1f4e79; }
        .tag-step { background: #f3e7d7; color: #a8541a; }
        .tag-entrance { background: #f8ddd8; color: #b33a2a; }
        .tag-section { background: #dde9f6; color: #1f4e79; }
        .tag-unknown { background: #f8d7d2; color: #b33a2a; }
        .empty { color: #999; padding: 8px; }
        .count { color: #888; margin-left: 6px; }
      </style>
      <h3>图层识别结果</h3>
      <div id="log-root"><div class="empty">尚未导入数据</div></div>
    `;
    this.root = this.shadowRoot!.getElementById('log-root') as HTMLDivElement;
  }

  setLog(entries: RecognitionEntry[]): void {
    if (!entries.length) {
      this.root.innerHTML = '<div class="empty">无识别记录</div>';
      return;
    }
    const label: Record<string, string> = {
      wall: '院墙',
      house: '房屋',
      step: '踏步',
      entrance: '出入口',
      section: '剖切线',
      unknown: '未识别',
    };
    // 同名图层合并
    const merged = new Map<string, RecognitionEntry>();
    for (const e of entries) {
      const key = `${e.rawLayer}:${e.mappedTo}`;
      const prev = merged.get(key);
      if (prev) prev.featureCount += e.featureCount;
      else merged.set(key, { ...e });
    }
    this.root.innerHTML = [...merged.values()]
      .map(
        (e) => `
        <div class="entry">
          <span class="layer">${e.rawLayer}<span class="count">×${e.featureCount}</span></span>
          <span class="tag tag-${e.mappedTo}">${label[e.mappedTo]}</span>
        </div>`,
      )
      .join('');
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'recognition-log': RecognitionLog;
  }
}
