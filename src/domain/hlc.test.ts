import { describe, expect, it } from 'vitest';
import { compareHlc, HlcClock } from './hlc';

describe('HLC', () => {
  it('物理时间优先定序', () => {
    expect(compareHlc({ physical: 2, logical: 9, node: 'a' }, { physical: 1, logical: 0, node: 'z' })).toBe(1);
  });

  it('物理相同时按逻辑计数', () => {
    expect(compareHlc({ physical: 1, logical: 2, node: 'a' }, { physical: 1, logical: 3, node: 'a' })).toBe(-1);
  });

  it('全相同时按 node 字典序兜底，保证全序', () => {
    expect(compareHlc({ physical: 1, logical: 1, node: 'a' }, { physical: 1, logical: 1, node: 'b' })).toBe(-1);
    expect(compareHlc({ physical: 1, logical: 1, node: 'b' }, { physical: 1, logical: 1, node: 'b' })).toBe(0);
  });

  it('同毫秒连续 tick 只增逻辑计数', () => {
    const c = new HlcClock('node-a', 100);
    const t1 = c.tick(100);
    const t2 = c.tick(100);
    expect(t1.physical).toBe(100);
    expect(t2.logical).toBeGreaterThan(t1.logical);
  });

  it('observe 远端时钟后保持因果序', () => {
    const local = new HlcClock('a', 10);
    local.observe({ physical: 20, logical: 5, node: 'b' }, 15);
    const t = local.current();
    expect(t.physical).toBe(20);
    expect(t.logical).toBe(6);
    const next = local.tick(20);
    expect(next.logical).toBe(7);
  });
});
