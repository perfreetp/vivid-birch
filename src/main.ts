import { registerComponents } from './components/componentRegistry';
import { AppShell } from './components/app-shell';
import { provideContext, type AppContext } from './components/context';
import { Store } from './state/store';
import { createDefaultDocument, type Role } from './state/schema';
import { BroadcastChannelTransport } from './state/collab/broadcastTransport';
import { CollabCoordinator } from './state/collab/coordinator';
import type { SceneController } from './engine/SceneController';

function boot(): void {
  registerComponents();
  if (!customElements.get('app-shell')) customElements.define('app-shell', AppShell);

  const params = new URLSearchParams(location.search);
  const role: Role = params.get('role') === 'compositor' ? 'compositor' : 'supervisor';
  const sessionId = `${role}-${Math.random().toString(36).slice(2, 8)}`;
  const sceneId = params.get('scene') ?? 'valley-shared-scene';

  const store = new Store(createDefaultDocument(sceneId), { sessionId, role });
  const transport = new BroadcastChannelTransport(`valley-scene-${sceneId}`);
  const collab = new CollabCoordinator(store, transport, { sessionId, role });

  const toastHost = document.createElement('div');
  document.body.appendChild(toastHost);
  const toast: AppContext['toast'] = (message, kind = 'info') => {
    const el = document.createElement('div');
    el.className = `toast${kind === 'conflict' ? ' conflict' : ''}`;
    el.textContent = message;
    toastHost.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  };

  const ctx: AppContext = {
    store,
    collab,
    role,
    setRole: (next: Role) => {
      ctx.role = next;
    },
    controller: null as SceneController | null,
    toast,
  };

  const shell = document.createElement('app-shell') as HTMLElement;
  provideContext(shell, ctx);
  document.getElementById('app')!.appendChild(shell);

  // 撤销冲突提示（协同守卫触发时）
  store.emitter.on('change', (change) => {
    if (change.origin === 'undo' && change.conflicts.length > 0) {
      toast(`部分字段已被协作者改动并保留：${change.conflicts.join('、')}`, 'conflict');
    }
  });

  // 定期广播 presence，让对端标签页感知在线状态
  window.addEventListener('beforeunload', () => collab.close());
}

boot();
