import { requireContext } from './context';

/** 应用外壳：三栏布局，承载工具栏、视口、侧栏面板与时间线。 */
export class AppShell extends HTMLElement {
  connectedCallback(): void {
    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { display: grid; grid-template-rows: 48px 1fr 190px;
          grid-template-columns: 1fr 330px;
          grid-template-areas: "top top" "view side" "time side";
          height: 100vh; gap:1px; background: var(--border); }
        .top { grid-area: top; display:flex; flex-direction:column; }
        valley-viewport { grid-area: view; }
        .side { grid-area: side; background: var(--panel); overflow-y:auto; }
        valley-timeline { grid-area: time; }
      </style>
      <div class="top">
        <valley-toolbar></valley-toolbar>
        <valley-presence></valley-presence>
      </div>
      <valley-viewport></valley-viewport>
      <div class="side">
        <valley-camera-panel></valley-camera-panel>
        <valley-sun-panel></valley-sun-panel>
        <valley-fog-panel></valley-fog-panel>
        <valley-vegetation-panel></valley-vegetation-panel>
      </div>
      <valley-timeline></valley-timeline>
    `;
    this.addEventListener('app:save', () => this.save());
    this.addEventListener('app:export', () => this.exportPackage());
  }

  private async save(): Promise<void> {
    const ctx = requireContext(this);
    const { DraftPersistence } = await import('../state/persistence');
    const persistence = new DraftPersistence();
    await persistence.saveDraft({
      sceneId: ctx.store.state.sceneId,
      document: ctx.store.state,
      clocks: ctx.store.fieldClocks,
      savedAt: Date.now(),
    });
    ctx.toast('场景底稿已存入 IndexedDB');
  }

  private async exportPackage(): Promise<void> {
    const ctx = requireContext(this);
    const { buildShotPackage } = await import('../export/packageBuilder');
    const { buildDeliveryZip } = await import('../export/zipWriter');
    const pkg = buildShotPackage(ctx.store.state, new Date().toISOString());
    const { bytes, entries } = buildDeliveryZip(pkg, {});
    const blob = new Blob([bytes.slice().buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `valley-shots-${ctx.store.state.sceneId}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    ctx.toast(`已导出镜头包（${entries.length} 个条目）`);
  }
}
