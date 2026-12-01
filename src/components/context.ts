import type { Store } from '../state/store';
import type { CollabCoordinator } from '../state/collab/coordinator';
import type { SceneController } from '../engine/SceneController';
import type { Role } from '../state/schema';

/** 应用级依赖容器，Web Components 通过最近的 app-shell 获取。 */
export interface AppContext {
  store: Store;
  collab: CollabCoordinator;
  role: Role;
  setRole: (role: Role) => void;
  controller: SceneController | null;
  toast: (message: string, kind?: 'info' | 'conflict') => void;
}

const CONTEXT_KEY = Symbol('valley-app-context');

type ContextHost = HTMLElement & { [CONTEXT_KEY]?: AppContext };

export function provideContext(host: HTMLElement, ctx: AppContext): void {
  (host as ContextHost)[CONTEXT_KEY] = ctx;
}

/**
 * 沿 composed tree 向上查找（可穿透 shadow boundary）：
 * 自定义元素的 getRootNode() 拿到 shadow root，其 host 继续向上，直到 app-shell。
 */
export function requireContext(el: HTMLElement): AppContext {
  let node: Node | null = el;
  while (node) {
    if (node instanceof HTMLElement) {
      const ctx = (node as ContextHost)[CONTEXT_KEY];
      if (ctx) return ctx;
    }
    const root = node.getRootNode();
    if (root instanceof ShadowRoot) {
      node = root.host;
    } else {
      node = node.parentNode;
    }
  }
  throw new Error('AppContext 未提供：组件必须挂载在 app-shell 内');
}
