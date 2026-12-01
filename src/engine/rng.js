// 确定性哈希随机：同一 (seed, i, j, salt) 永远得到同一个 [0,1) 值。
// 撒布的所有随机量都从这里取，保证"同一个种子撒出来的分布完全一样"。

export function hashUint(seed, a, b, c = 0) {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (a | 0), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h ^ (c | 0), 0x27d4eb2f);
  h ^= h >>> 15;
  return h >>> 0;
}

export function rand01(seed, a, b, c = 0) {
  return hashUint(seed, a, b, c) / 4294967296;
}
