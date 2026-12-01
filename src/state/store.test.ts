import { describe, expect, it } from 'vitest';
import { Store } from './store';
import { LoopbackTransport } from './collab/loopbackTransport';
import { CollabCoordinator } from './collab/coordinator';
import { createDefaultDocument, type SessionOrigin } from './schema';

function makeStore(role: 'supervisor' | 'compositor', sessionId: string, start = 1000) {
  let t = start;
  const store = new Store(createDefaultDocument('scene-1'), { sessionId, role }, () => t);
  const tick = (ms: number) => {
    t += ms;
  };
  return { store, tick, origin: { sessionId, role } as SessionOrigin };
}

function wire(bus: string, a: { store: Store; origin: SessionOrigin }, b: { store: Store; origin: SessionOrigin }) {
  const ta = new LoopbackTransport(bus, a.origin.sessionId);
  const tb = new LoopbackTransport(bus, b.origin.sessionId);
  const ca = new CollabCoordinator(a.store, ta, a.origin);
  const cb = new CollabCoordinator(b.store, tb, b.origin);
  return { ca, cb };
}

describe('Store 基础', () => {
  it('本地写入更新文档并产生撤销步', () => {
    const { store } = makeStore('compositor', 's1');
    store.dispatch([{ path: 'sun.azimuth', value: 1.23 }], { label: 'drag-sun' });
    expect(store.state.sun.azimuth).toBe(1.23);
    expect(store.canUndo).toBe(true);
  });

  it('同 coalesceKey 的连续拖拽合并为单步撤销', () => {
    const { store, tick } = makeStore('compositor', 's1');
    const initial = store.state.sun.elevation;
    for (let i = 0; i < 5; i++) {
      store.dispatch([{ path: 'sun.elevation', value: 0.1 + i * 0.01 }], {
        label: 'drag-sun',
        coalesceKey: 'sun-drag',
      });
      tick(16);
    }
    store.undo();
    expect(store.state.sun.elevation).toBe(initial);
    expect(store.canUndo).toBe(false);
  });
});

describe('撤销 × 远程协同冲突矩阵', () => {
  it('光位与雾层路径不相交：并发编辑互不冲掉', () => {
    const a = makeStore('compositor', 'alpha');
    const b = makeStore('supervisor', 'beta');
    const { ca, cb } = wire('bus-1', a, b);

    const sunCmd = a.store.dispatch(
      [{ path: 'sun.azimuth', value: 2.0 }],
      { label: 'drag-sun' },
    );
    ca.commit(sunCmd);
    a.tick(5);

    const fogCmd = b.store.dispatch(
      [{ path: 'fogLayers.f1', value: { id: 'f1', name: '谷底雾', order: 0, band: { bottom: 0, top: 12 }, horizontalBounds: { cx: 0, cz: 0, rx: 80, rz: 80 }, density: 0.4, color: [1, 1, 1], conformToTerrain: true } }],
      { label: 'add-fog' },
    );
    cb.commit(fogCmd);

    expect(b.store.state.sun.azimuth).toBe(2.0);
    expect(a.store.state.fogLayers.f1.density).toBe(0.4);
  });

  it('远程改写过的字段在本地撤销时被跳过并报告冲突', () => {
    const a = makeStore('supervisor', 'alpha');
    const b = makeStore('compositor', 'beta');
    const { ca, cb } = wire('bus-2', a, b);

    // A 以字段级写入摆机位（位置与焦点分别成路径，与真实拖拽提交一致）
    const c1 = a.store.dispatch(
      [
        { path: 'cameras.cam1.name', value: '1机' },
        { path: 'cameras.cam1.position', value: [1, 2, 3] },
        { path: 'cameras.cam1.focusTarget', value: [0, 0, 0] },
      ],
      { label: 'place-camera' },
    );
    ca.commit(c1);
    a.tick(10);

    // B 远程改同一机位的焦点字段
    const c2 = b.store.dispatch(
      [{ path: 'cameras.cam1.focusTarget', value: [9, 9, 9] }],
      { label: 'edit-focus' },
    );
    cb.commit(c2);
    b.tick(10);

    // A 撤销摆机位：焦点路径时钟已被 B 推进 → 跳过并报告；其余 A 独有字段回退
    const undoCmd = a.store.undo();
    expect(a.store.recentConflicts).toContain('cameras.cam1.focusTarget');
    expect(a.store.state.cameras.cam1.focusTarget).toEqual([9, 9, 9]);
    if (undoCmd) ca.commit(undoCmd);
    expect(b.store.state.cameras.cam1.focusTarget).toEqual([9, 9, 9]);
  });

  it('远程 delta 不进入本地撤销栈', () => {
    const a = makeStore('compositor', 'alpha');
    const b = makeStore('supervisor', 'beta');
    const { cb } = wire('bus-3', a, b);
    const remote = b.store.dispatch([{ path: 'sun.intensity', value: 5 }], { label: 'sun' });
    cb.commit(remote);
    expect(a.store.canUndo).toBe(false);
    expect(a.store.state.sun.intensity).toBe(5);
  });

  it('同字段并发写由 HLC 确定性裁决（后发生者胜）', () => {
    const a = makeStore('compositor', 'alpha', 1000);
    const b = makeStore('supervisor', 'beta', 2000); // b 的物理时钟更晚
    const { ca } = wire('bus-4', a, b);
    const cmdA = a.store.dispatch([{ path: 'sun.elevation', value: 0.1 }], { label: 'sun' });
    a.tick(1);
    const cmdB = b.store.dispatch([{ path: 'sun.elevation', value: 0.9 }], { label: 'sun' });
    // A 先发出，B 的命令到达 A
    ca.commit(cmdA);
    a.store.applyRemote(cmdB);
    expect(a.store.state.sun.elevation).toBe(0.9);
    // B 的旧命令再到达也无法回滚
    const res = b.store.applyRemote(cmdA);
    expect(res.skipped).toContain('sun.elevation');
    expect(b.store.state.sun.elevation).toBe(0.9);
  });

  it('redo 在新本地命令后清空', () => {
    const { store } = makeStore('supervisor', 's9');
    store.dispatch([{ path: 'atmosphere.fogDensity', value: 0.01 }], { label: 'fog' });
    store.undo();
    expect(store.canRedo).toBe(true);
    store.dispatch([{ path: 'atmosphere.fogDensity', value: 0.02 }], { label: 'fog2' });
    expect(store.canRedo).toBe(false);
  });
});

describe('快照交换', () => {
  it('迟到节点通过 snapshot 获得全量文档与时钟', () => {
    const early = makeStore('supervisor', 'early');
    const late = makeStore('compositor', 'late');
    const cmd = early.store.dispatch(
      [{ path: 'sun.shaftEnabled', value: false }],
      { label: 'toggle-shaft' },
    );
    late.store.replaceSnapshot(early.store.state, early.store.fieldClocks);
    expect(late.store.state.sun.shaftEnabled).toBe(false);
    // 旧命令到达应被时钟挡下
    const res = late.store.applyRemote(cmd);
    expect(res.skipped.length).toBeGreaterThan(0);
  });
});
