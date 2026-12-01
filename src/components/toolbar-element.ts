import { requireContext } from './context';
import type { DragMode } from '../engine/picking/dragSession';

/** 顶部工具栏：角色、拖拽模式、撤销重做、保存、导出。 */
export class ToolbarElement extends HTMLElement {
  private shadow!: ShadowRoot;

  connectedCallback(): void {
    this.shadow = this.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = `
      <style>
        :host { grid-area: topbar; display: flex; align-items: center; gap: 10px; padding: 0 14px;
          background: var(--panel); border-bottom: 1px solid var(--border); }
        .title { font-weight: 700; color: var(--accent); letter-spacing: 0.05em; }
        .group { display: flex; gap: 6px; align-items: center; padding-left: 12px; border-left: 1px solid var(--border); }
        select, button { width: auto; }
        .role-sup { color: var(--accent-2); font-weight: 600; }
        .role-comp { color: var(--accent); font-weight: 600; }
      </style>
      <span class="title">谷口逆光调光</span>
      <div class="group">
        <span class="muted">角色</span>
        <select id="role">
          <option value="supervisor">视效总监（搭景）</option>
          <option value="compositor">合成师（调光）</option>
        </select>
        <span id="role-tag" class="role-sup">总监</span>
      </div>
      <div class="group">
        <span class="muted">拖拽</span>
        <button data-mode="none" class="toggled">选择</button>
        <button data-mode="camera">机位</button>
        <button data-mode="sun">光位</button>
        <button data-mode="fog">雾层</button>
      </div>
      <div class="group">
        <button id="undo">↶ 撤销机位</button>
        <button id="redo">↷ 重做</button>
      </div>
      <div class="spacer"></div>
      <div class="group">
        <button id="save">存底稿</button>
        <button id="export" class="primary">导出镜头包</button>
      </div>
    `;
    this.bind();
  }

  private bind(): void {
    const ctx = requireContext(this);
    const roleSel = this.shadow.getElementById('role') as HTMLSelectElement;
    const roleTag = this.shadow.getElementById('role-tag')!;
    roleSel.value = ctx.role;
    roleSel.addEventListener('change', () => {
      const role = roleSel.value as 'supervisor' | 'compositor';
      ctx.setRole(role);
      roleTag.textContent = role === 'supervisor' ? '总监' : '合成师';
      roleTag.className = role === 'supervisor' ? 'role-sup' : 'role-comp';
    });

    this.shadow.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shadow.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('toggled'));
        btn.classList.add('toggled');
        const mode = btn.dataset.mode as DragMode;
        ctx.controller?.beginDrag(mode);
      });
    });

    const undoBtn = this.shadow.getElementById('undo')!;
    const redoBtn = this.shadow.getElementById('redo')!;
    undoBtn.addEventListener('click', () => {
      const cmd = ctx.store.undo();
      if (cmd) ctx.collab.commit(cmd);
      if (ctx.store.recentConflicts.length > 0) {
        ctx.toast(`部分回退：${ctx.store.recentConflicts.join('、')} 已被协作者改动，予以保留`, 'conflict');
      }
    });
    redoBtn.addEventListener('click', () => {
      const cmd = ctx.store.redo();
      if (cmd) ctx.collab.commit(cmd);
    });

    this.shadow.getElementById('save')!.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('app:save'));
    });
    this.shadow.getElementById('export')!.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('app:export'));
    });

    ctx.store.emitter.on('history', (h) => {
      (undoBtn as HTMLButtonElement).disabled = !h.canUndo;
      (redoBtn as HTMLButtonElement).disabled = !h.canRedo;
    });
  }
}
