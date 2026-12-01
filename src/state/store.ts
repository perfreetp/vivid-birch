import { HlcClock, compareHlc, type HLC } from '../domain/hlc';
import {
  clockUnchanged,
  getAtPath,
  mergeWrites,
  type ChangeSet,
} from './reconciler';
import { Emitter } from './events';
import {
  DELETE_TOKEN,
  uid,
  type Command,
  type FieldWrite,
  type SceneDocument,
  type SessionOrigin,
} from './schema';

interface InverseRecord {
  path: string;
  /** 本命令安装的前向时钟，撤销时做守卫 */
  forwardHlc: HLC;
  /** 撤销要写回的旧值（DELETE_TOKEN 表示该路径原本不存在） */
  inverseValue: unknown;
}

interface HistoryEntry {
  commandId: string;
  label: string;
  coalesceKey: string | undefined;
  records: InverseRecord[];
}

export interface StoreEvents extends Record<string, unknown> {
  change: ChangeSet;
  history: { canUndo: boolean; canRedo: boolean; conflicts: string[] };
}

export interface DispatchOptions {
  label: string;
  coalesceKey?: string;
}

/**
 * 场景文档唯一变更入口。
 * - 本地变更经 dispatch 落盘、进撤销栈、（由 CollabCoordinator）广播
 * - 远端变更经 applyRemote 合并，永不进撤销栈
 * - 撤销/重做逐字段 HLC 守卫，绝不覆盖协作者后续改动
 */
export class Store {
  private doc: SceneDocument;
  private clocks: Record<string, HLC> = {};
  private readonly clock: HlcClock;
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];
  private lastConflicts: string[] = [];
  readonly emitter = new Emitter<StoreEvents>();

  constructor(
    initial: SceneDocument,
    private readonly origin: SessionOrigin,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.doc = initial;
    this.clock = new HlcClock(origin.sessionId, now());
  }

  get state(): SceneDocument {
    return this.doc;
  }

  get fieldClocks(): Record<string, HLC> {
    return this.clocks;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** 本地提交一批字段写（同一事务共享一次 HLC tick）。 */
  dispatch(writes: Array<{ path: string; value: unknown }>, options: DispatchOptions): Command {
    const stamp = this.clock.tick(this.now());
    const stamped: FieldWrite[] = writes.map((w) => ({ ...w, hlc: { ...stamp } }));
    // 逆写值必须在合并前从旧文档捕获
    const entry: HistoryEntry = {
      commandId: uid('cmd'),
      label: options.label,
      coalesceKey: options.coalesceKey,
      records: stamped.map((write) => ({
        path: write.path,
        forwardHlc: write.hlc,
        inverseValue: this.readPriorValue(write.path),
      })),
    };

    const result = mergeWrites(this.doc, this.clocks, stamped);
    this.doc = result.doc;
    this.clocks = result.clocks;

    this.coalesceOrPush(entry);
    this.redoStack.length = 0;

    const command: Command = {
      id: entry.commandId,
      origin: this.origin,
      base: stamp,
      writes: stamped,
      label: options.label,
      coalesceKey: options.coalesceKey,
    };
    this.emitter.emit('change', {
      paths: result.applied.map((w) => w.path),
      origin: 'local',
      conflicts: [],
    });
    this.emitHistory();
    return command;
  }

  /** 远端命令：观察时钟后 LWW 合并；不进撤销栈。 */
  applyRemote(command: Command): { applied: string[]; skipped: string[] } {
    for (const write of command.writes) this.clock.observe(write.hlc, this.now());
    const result = mergeWrites(this.doc, this.clocks, command.writes);
    this.doc = result.doc;
    this.clocks = result.clocks;
    if (result.applied.length > 0) {
      this.emitter.emit('change', {
        paths: result.applied.map((w) => w.path),
        origin: 'remote',
        conflicts: [],
      });
    }
    return {
      applied: result.applied.map((w) => w.path),
      skipped: result.skipped.map((w) => w.path),
    };
  }

  /** 全量快照覆盖（迟到标签页加入时）。 */
  replaceSnapshot(document: SceneDocument, clocks: Record<string, HLC>): void {
    this.doc = document;
    this.clocks = { ...clocks };
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.emitter.emit('change', { paths: [], origin: 'remote', conflicts: [] });
    this.emitHistory();
  }

  undo(): Command | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    const conflicts: string[] = [];
    const writes: FieldWrite[] = [];
    const redoRecords: InverseRecord[] = [];

    for (const record of entry.records) {
      if (!clockUnchanged(this.clocks[record.path], record.forwardHlc)) {
        conflicts.push(record.path);
        continue;
      }
      const hlc = this.clock.tick(this.now());
      // 原路径不存在（逆值为 DELETE_TOKEN）时直接跳过，恢复后的字段才生成 redo 记录
      if (record.inverseValue === DELETE_TOKEN) {
        writes.push({ path: record.path, value: DELETE_TOKEN, hlc: { ...hlc } });
        continue;
      }
      writes.push({ path: record.path, value: record.inverseValue, hlc: { ...hlc } });
      redoRecords.push({
        path: record.path,
        forwardHlc: { ...hlc },
        inverseValue: getAtPath(this.doc, record.path),
      });
    }

    if (writes.length > 0) {
      const result = mergeWrites(this.doc, this.clocks, writes);
      this.doc = result.doc;
      this.clocks = result.clocks;
    }
    this.lastConflicts = conflicts;
    this.redoStack.push({
      commandId: uid('redo'),
      label: entry.label,
      coalesceKey: undefined,
      records: redoRecords,
    });
    this.emitter.emit('change', {
      paths: writes.map((w) => w.path),
      origin: 'undo',
      conflicts,
    });
    this.emitHistory();

    return writes.length > 0
      ? {
          id: uid('cmd'),
          origin: this.origin,
          base: this.clock.current(),
          writes,
          label: `undo:${entry.label}`,
        }
      : null;
  }

  redo(): Command | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    const conflicts: string[] = [];
    const writes: FieldWrite[] = [];
    const undoRecords: InverseRecord[] = [];

    for (const record of entry.records) {
      if (!clockUnchanged(this.clocks[record.path], record.forwardHlc)) {
        conflicts.push(record.path);
        continue;
      }
      const hlc = this.clock.tick(this.now());
      writes.push({ path: record.path, value: record.inverseValue, hlc: { ...hlc } });
      undoRecords.push({
        path: record.path,
        forwardHlc: { ...hlc },
        inverseValue: getAtPath(this.doc, record.path),
      });
    }
    if (writes.length > 0) {
      const result = mergeWrites(this.doc, this.clocks, writes);
      this.doc = result.doc;
      this.clocks = result.clocks;
    }
    this.lastConflicts = conflicts;
    this.undoStack.push({
      commandId: uid('undo'),
      label: entry.label,
      coalesceKey: undefined,
      records: undoRecords,
    });
    this.emitter.emit('change', {
      paths: writes.map((w) => w.path),
      origin: 'undo',
      conflicts,
    });
    this.emitHistory();

    return writes.length > 0
      ? {
          id: uid('cmd'),
          origin: this.origin,
          base: this.clock.current(),
          writes,
          label: `redo:${entry.label}`,
        }
      : null;
  }

  get recentConflicts(): string[] {
    return this.lastConflicts;
  }

  /** 合并连续同 coalesceKey 的历史项；首帧的旧值得以保留，拖拽只算一步。 */
  private coalesceOrPush(entry: HistoryEntry): void {
    const top = this.undoStack[this.undoStack.length - 1];
    if (!entry.coalesceKey || !top || top.coalesceKey !== entry.coalesceKey) {
      this.undoStack.push(entry);
      return;
    }
    const known = new Set(top.records.map((r) => r.path));
    for (const record of entry.records) {
      if (known.has(record.path)) {
        const existing = top.records.find((r) => r.path === record.path)!;
        existing.forwardHlc = record.forwardHlc;
      } else {
        top.records.push(record);
      }
    }
  }

  private readPriorValue(path: string): unknown {
    // 台账没有时钟只说明该字段从未被协同写过，文档里仍可能有初始值；
    // 仅当文档中确实取不到时才视为“原本不存在”，撤销时删除。
    const value = getAtPath(this.doc, path);
    return value === undefined ? DELETE_TOKEN : value;
  }

  private emitHistory(): void {
    this.emitter.emit('history', {
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      conflicts: this.lastConflicts,
    });
  }
}

/** 测试辅助：断言 HLC 序。 */
export function assertLater(a: HLC, b: HLC): boolean {
  return compareHlc(a, b) > 0;
}
