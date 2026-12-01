/**
 * HLC — 混合逻辑时钟（Hybrid Logical Clock）。
 * 纯 TS、零依赖；为协同合并提供全序：physical → logical → nodeId 字典序。
 */

export interface HLC {
  /** 发起方物理时间（ms） */
  physical: number;
  /** 单调逻辑计数 */
  logical: number;
  /** 节点（会话）id，兜底定序 */
  node: string;
}

export function hlc(physical: number, logical: number, node: string): HLC {
  return { physical, logical, node };
}

/** 全序比较：-1 | 0 | 1 */
export function compareHlc(a: HLC, b: HLC): number {
  if (a.physical !== b.physical) return a.physical < b.physical ? -1 : 1;
  if (a.logical !== b.logical) return a.logical < b.logical ? -1 : 1;
  if (a.node === b.node) return 0;
  return a.node < b.node ? -1 : 1;
}

export function equalHlc(a: HLC, b: HLC): boolean {
  return compareHlc(a, b) === 0;
}

/** 本地 HLC 推进器：收到远端时钟后按 max(本地物理, 远端物理) 规则tick。 */
export class HlcClock {
  private last: HLC;

  constructor(node: string, now: number = 0) {
    this.last = { physical: now, logical: 0, node };
  }

  get node(): string {
    return this.last.node;
  }

  /** 本地新事件（物理时间由外部注入，便于测试确定性）。 */
  tick(now: number): HLC {
    if (now > this.last.physical) {
      this.last = { physical: now, logical: 0, node: this.last.node };
    } else {
      this.last = { ...this.last, logical: this.last.logical + 1 };
    }
    return { ...this.last };
  }

  /** 观察到远端时钟后推进（收消息时调用）。 */
  observe(remote: HLC, now: number): HLC {
    const phys = Math.max(now, this.last.physical, remote.physical);
    let logical = 0;
    if (phys === this.last.physical && phys === remote.physical) {
      logical = Math.max(this.last.logical, remote.logical) + 1;
    } else if (phys === this.last.physical) {
      logical = this.last.logical + 1;
    } else if (phys === remote.physical) {
      logical = remote.logical + 1;
    }
    this.last = { physical: phys, logical, node: this.last.node };
    return { ...this.last };
  }

  current(): HLC {
    return { ...this.last };
  }
}
