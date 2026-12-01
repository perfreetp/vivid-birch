/** 极简类型化事件发射器 */
export class Emitter<E extends Record<string, unknown>> {
  private handlers = new Map<keyof E, Set<(payload: E[keyof E]) => void>>();

  on<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as (payload: E[keyof E]) => void);
    return () => this.off(type, fn);
  }

  off<K extends keyof E>(type: K, fn: (payload: E[K]) => void): void {
    this.handlers.get(type)?.delete(fn as (payload: E[keyof E]) => void);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) fn(payload);
  }
}
