import { writable, get } from 'svelte/store';
import { generate } from './data.js';

// 流域数据（模拟测绘读入：流向栅格 + 汇流累积量 → 河网矢量）
export const network = generate();

// 分级阈值（4 个，升序，单位：汇流累积量/河段条数）
export const thresholds = writable(network.defaultThresholds.slice());
// 历史版本栈：每次拖阈值前压入上一版，用于"翻回上一版对比"
export const history = writable([]);

export const selectedId = writable(null);       // 选中河段 id（两视图联动）
export const viewMode = writable('basin');      // 'basin' | 'danger'
export const focusReq = writable(null);         // {x, y, ts} 请求地图定位
export const mapCmd = writable(null);           // {type:'fit'|'rotate'|'export', ...}
export const busy = writable(false);            // 重着色中

export function undoThresholds() {
  const h = get(history);
  if (!h.length) return false;
  history.set(h.slice(0, -1));
  thresholds.set(h[h.length - 1].slice());
  return true;
}
