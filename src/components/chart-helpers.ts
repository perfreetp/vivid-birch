export { CLASS_COLORS } from '../types'

/** 与地图色带一致的分级（返回 0..6） */
export function classOfSafe(v: number, thresholds: number[]): number {
  for (let i = 0; i < thresholds.length; i++) if (v < thresholds[i]) return i
  return 6
}
