// 植被参考库：树种 + 高度区间 + 坡位偏好（谷底/下坡/中坡/上坡权重）+ 坡度上限。
export const DEFAULT_SPECIES = [
  { id: 'spruce', name: '云杉', shape: 'cone', color: '#2e6b34', hMin: 12, hMax: 20, maxSlope: 45, weight: 1.2, bandPref: [0.8, 1.0, 0.9, 0.5] },
  { id: 'pine',   name: '红松', shape: 'cone', color: '#3d7a3a', hMin: 14, hMax: 24, maxSlope: 38, weight: 1.0, bandPref: [1.0, 0.9, 0.6, 0.3] },
  { id: 'birch',  name: '白桦', shape: 'blob', color: '#7fb069', hMin: 8,  hMax: 14, maxSlope: 30, weight: 0.9, bandPref: [1.2, 0.8, 0.4, 0.2] },
  { id: 'aspen',  name: '山杨', shape: 'blob', color: '#a3b18a', hMin: 6,  hMax: 10, maxSlope: 35, weight: 0.7, bandPref: [0.7, 1.0, 0.8, 0.5] },
  { id: 'shrub',  name: '灌木丛', shape: 'blob', color: '#588157', hMin: 1, hMax: 2.5, maxSlope: 60, weight: 1.4, bandPref: [0.8, 0.9, 1.0, 0.9] },
];

let uid = 0;
export function newSpecies() {
  uid += 1;
  return {
    id: `sp_${Date.now().toString(36)}_${uid}`,
    name: `新树种${uid}`,
    shape: 'cone',
    color: '#4c8c4a',
    hMin: 6, hMax: 12,
    maxSlope: 40,
    weight: 1,
    bandPref: [1, 1, 1, 1],
  };
}
