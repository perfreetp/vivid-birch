import { requireContext } from './context';

/** 协同 presence 条：显示对端角色与其选中字段，验证多标签页实时协同。 */
export class PresenceBar extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        :host { display:flex; align-items:center; gap:10px; padding: 8px 12px; background: var(--panel);
          border-bottom: 1px solid var(--border); }
        .peer { background: var(--panel-2); border:1px solid var(--border); border-radius: 20px;
          padding: 3px 12px; font-size: 12px; }
        .dot { display:inline-block; width:8px; height:8px; border-radius:50%; background: var(--ok); margin-right:6px; }
      </style>
      <span class="muted">协同：</span>
      <div id="peers" style="display:flex;gap:8px"></div>
    `;
    const ctx = requireContext(this);
    ctx.collab.emitter.on('presence', () => this.render());
    setInterval(() => ctx.collab.broadcastPresence(null), 3000);
    ctx.collab.broadcastPresence(null);
    this.render();
  }

  private render(): void {
    const ctx = requireContext(this);
    const host = this.shadow.getElementById('peers')!;
    const peers = ctx.collab.peersList;
    host.innerHTML = peers.length
      ? peers
          .map(
            (p) =>
              `<span class="peer"><span class="dot"></span>${p.role === 'supervisor' ? '视效总监' : '合成师'} · ${p.sessionId.slice(0, 6)}</span>`,
          )
          .join('')
      : '<span class="muted">暂无对端（再开一个标签页即自动组网）</span>';
  }
}
