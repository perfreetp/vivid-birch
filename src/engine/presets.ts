import type { WoodSpecies } from './types';

export interface WoodPreset {
  id: WoodSpecies;
  label: string;
  /** 基色 / 深色 / 亮色（木纹分层用） */
  base: [number, number, number];
  dark: [number, number, number];
  light: [number, number, number];
  /** 木纹对比度 0..1 */
  grainStrength: number;
  /** 年轮条纹密度（每 mm 的条纹频次系数） */
  ringFreq: number;
  /** 木节概率 0..1（每个候选格） */
  knotChance: number;
  /** 纤维粗糙感 0..1（影响凹凸与毛刺） */
  roughness: number;
}

export const WOOD_PRESETS: Record<WoodSpecies, WoodPreset> = {
  camphor: {
    id: 'camphor',
    label: '樟木',
    base: [188, 138, 84],
    dark: [128, 82, 42],
    light: [222, 178, 122],
    grainStrength: 0.85,
    ringFreq: 0.045,
    knotChance: 0.22,
    roughness: 0.55,
  },
  pear: {
    id: 'pear',
    label: '梨木',
    base: [172, 122, 78],
    dark: [118, 74, 40],
    light: [206, 160, 112],
    grainStrength: 0.6,
    ringFreq: 0.06,
    knotChance: 0.1,
    roughness: 0.35,
  },
  boxwood: {
    id: 'boxwood',
    label: '黄杨木',
    base: [206, 172, 112],
    dark: [152, 112, 60],
    light: [236, 204, 148],
    grainStrength: 0.42,
    ringFreq: 0.085,
    knotChance: 0.05,
    roughness: 0.22,
  },
  catalpa: {
    id: 'catalpa',
    label: '梓木',
    base: [158, 108, 66],
    dark: [100, 62, 32],
    light: [196, 146, 96],
    grainStrength: 0.72,
    ringFreq: 0.038,
    knotChance: 0.16,
    roughness: 0.48,
  },
};

export const WOOD_LIST = Object.values(WOOD_PRESETS);
