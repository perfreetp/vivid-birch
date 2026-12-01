import { produce } from 'immer';
import { DELETE_TOKEN, type FieldWrite, type SceneDocument } from './schema';
import { compareHlc, equalHlc, type HLC } from '../domain/hlc';

/** 点路径读写：支持 Record 的字符串 key 与数组数字下标。 */
export function getAtPath(root: unknown, path: string): unknown {
  const parts = splitPath(path);
  let cur: unknown = root;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function setAtPath(root: unknown, path: string, value: unknown): void {
  const parts = splitPath(path);
  let cur: Record<string, unknown> = root as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = cur[key];
    if (next === null || next === undefined) {
      // 字段级写入允许自动创建中间容器（如新增 cameras.cam1.position）
      cur[key] = {};
      cur = cur[key] as Record<string, unknown>;
    } else {
      cur = next as Record<string, unknown>;
    }
  }
  const leaf = parts[parts.length - 1];
  if (value === DELETE_TOKEN) {
    delete cur[leaf];
  } else {
    cur[leaf] = value;
  }
}

function splitPath(path: string): string[] {
  return path.split('.').filter((p) => p.length > 0);
}

export interface MergeResult {
  applied: FieldWrite[];
  skipped: FieldWrite[];
  doc: SceneDocument;
  clocks: Record<string, HLC>;
}

/**
 * 纯函数 HLC 字段级 LWW 合并：incoming.hlc 严格大于当前字段时钟才覆盖。
 * Store 与协同测试共用；不触碰任何引擎/传输对象。
 */
export function mergeWrites(
  doc: SceneDocument,
  clocks: Record<string, HLC>,
  writes: readonly FieldWrite[],
): MergeResult {
  const applied: FieldWrite[] = [];
  const skipped: FieldWrite[] = [];
  const nextDoc = produce(doc, (draft) => {
    for (const write of writes) {
      const current = clocks[write.path];
      if (current && compareHlc(write.hlc, current) <= 0) {
        skipped.push(write);
        continue;
      }
      setAtPath(draft, write.path, write.value);
      applied.push(write);
    }
  });
  const nextClocks = produce(clocks, (draft) => {
    for (const write of applied) {
      draft[write.path] = write.hlc;
    }
  });
  return { applied, skipped, doc: nextDoc, clocks: nextClocks };
}

export interface ChangeSet {
  paths: string[];
  origin: 'local' | 'remote' | 'undo';
  conflicts: string[];
}

/** 撤销守卫：字段当前时钟是否仍等于前向写入时钟（未被他人改写）。 */
export function clockUnchanged(current: HLC | undefined, forward: HLC): boolean {
  return !!current && equalHlc(current, forward);
}
