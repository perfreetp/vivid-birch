// 分级色阶：干流最重，逐级变浅
export const CLASS_DEFS = [
  { key: 0, label: '支汊',     color: 0xbfd7ee, width: 40 },
  { key: 1, label: '三级支流', color: 0x8fbce6, width: 80 },
  { key: 2, label: '二级支流', color: 0x5b9bd5, width: 150 },
  { key: 3, label: '一级支流', color: 0x2f6fb8, width: 260 },
  { key: 4, label: '干流',     color: 0x0b3d91, width: 420 }
];

export const HIGHLIGHT = 0xff6d00;   // 选中醒目色
export const DOWNSTREAM = 0xffa94d;  // 下游汇入路径
export const DANGER = 0xd62828;      // 险工段

export function hex(c) {
  return '#' + c.toString(16).padStart(6, '0');
}

// 由 4 个汇流累积量阈值（升序）得到分类函数：class 0..4
export function classifyFactory(thresholds) {
  const [t1, t2, t3, t4] = thresholds;
  return (acc) => (acc >= t4 ? 4 : acc >= t3 ? 3 : acc >= t2 ? 2 : acc >= t1 ? 1 : 0);
}

export function countByClass(segs, classify) {
  const counts = [0, 0, 0, 0, 0];
  for (const s of segs) counts[classify(s.acc)]++;
  return counts;
}

export function fmtAcc(v) {
  if (v >= 10000) return (v / 10000).toFixed(1) + ' 万';
  if (v >= 1000) return (v / 1000).toFixed(1) + ' 千';
  return String(Math.round(v));
}
