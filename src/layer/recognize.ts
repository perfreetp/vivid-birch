import type { LayerKind, RawFeature } from '../types.js';

/**
 * 图层名自动识别（功能 1）。
 * 关键词覆盖中文测绘常见命名与英文别名，全部小写匹配，支持「院墙-外墙」这类复合命名。
 * 除三个语义图层外，还识别出入口与剖切线要素（在导入器中单独提取）。
 */
const KEYWORDS: Record<LayerKind, string[]> = {
  wall: ['院墙', '围墙', '外墙', '墙体', '院落边界', 'wall', 'enclosure'],
  house: ['房屋', '建筑', '正房', '厢房', '倒座', '民居', '房基', 'house', 'building', 'room'],
  step: ['踏步', '台阶', '阶梯', '石阶', 'step', 'stair'],
};

const ENTRANCE_KEYWORDS = ['出入口', '大门', '入口', '门头', 'entrance', 'door', 'gate'];
const SECTION_KEYWORDS = ['剖面', '剖切', 'section'];

export type RecognizedLayerKind = LayerKind | 'entrance' | 'section' | 'unknown';

export function recognizeLayer(layerName: string): RecognizedLayerKind {
  const name = layerName.toLowerCase();
  // 优先级：剖切/出入口 > 踏步 > 房屋 > 院墙，避免复合命名误判
  if (SECTION_KEYWORDS.some((k) => name.includes(k.toLowerCase()))) return 'section';
  if (ENTRANCE_KEYWORDS.some((k) => name.includes(k.toLowerCase()))) return 'entrance';
  const order: LayerKind[] = ['step', 'house', 'wall'];
  for (const kind of order) {
    if (KEYWORDS[kind].some((kw) => name.includes(kw.toLowerCase()))) return kind;
  }
  return 'unknown';
}

export interface RecognizedGroup {
  walls: RawFeature[];
  houses: RawFeature[];
  steps: RawFeature[];
  entrances: RawFeature[];
  sections: RawFeature[];
  unknown: RawFeature[];
}

export function groupFeatures(features: RawFeature[]): RecognizedGroup {
  const out: RecognizedGroup = {
    walls: [],
    houses: [],
    steps: [],
    entrances: [],
    sections: [],
    unknown: [],
  };
  for (const f of features) {
    const kind = recognizeLayer(f.layer);
    if (kind === 'wall') out.walls.push(f);
    else if (kind === 'house') out.houses.push(f);
    else if (kind === 'step') out.steps.push(f);
    else if (kind === 'entrance') out.entrances.push(f);
    else if (kind === 'section') out.sections.push(f);
    else out.unknown.push(f);
  }
  return out;
}
