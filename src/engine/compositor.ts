// 场 -> Canvas 合成 + 引擎调度（按层缓存，拖滑块只重算受影响层）
import { buildGrooveLayer, buildHeightAndInk, buildWearLayer, buildWoodLayer, createFields, mmToPx, pxToMM, type Fields } from './layers';
import { WOOD_PRESETS } from './presets';
import type { EngineOutput, ManualStroke, PlateParams, RectMM } from './types';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 合成颜色贴图：木纹底 + 凹槽暗化 + 磨损亮痕 + 墨色沉积 */
function compositeColor(f: Fields, params: PlateParams): HTMLCanvasElement {
  const canvas = makeCanvas(f.resX, f.resY);
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(f.resX, f.resY);
  const d = img.data;
  for (let i = 0; i < f.groove.length; i++) {
    const o = i * 4;
    let r = f.woodR[i];
    let g = f.woodG[i];
    let b = f.woodB[i];

    // 凹槽内木色压暗、偏暖褐
    const grooveShade = f.groove[i] * (1 - f.wear[i] * 0.4) * 0.45;
    r *= 1 - grooveShade;
    g *= 1 - grooveShade * 1.15;
    b *= 1 - grooveShade * 1.35;

    // 磨损亮痕：磨圆处褪成浅亮木色
    const wear = Math.min(1, f.wear[i]);
    r = r + (235 - r) * wear * 0.55;
    g = g + (214 - g) * wear * 0.5;
    b = b + (180 - b) * wear * 0.42;

    // 墨色沉积：暖黑压在低洼处
    const ink = f.ink[i];
    r *= 1 - ink * 0.82;
    g *= 1 - ink * 0.86;
    b *= 1 - ink * 0.9;

    d[o] = Math.round(r);
    d[o + 1] = Math.round(g);
    d[o + 2] = Math.round(b);
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function compositeGray(f: Fields, pick: (f: Fields, i: number) => number, min: number, max: number): HTMLCanvasElement {
  const canvas = makeCanvas(f.resX, f.resY);
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(f.resX, f.resY);
  const d = img.data;
  for (let i = 0; i < f.groove.length; i++) {
    const v = Math.round(255 * Math.min(1, Math.max(0, (pick(f, i) - min) / (max - min))));
    const o = i * 4;
    d[o] = d[o + 1] = d[o + 2] = v;
    d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function yieldToUI(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

export interface CacheEntry {
  params: PlateParams;
  fields: Fields;
  /** 已构建到哪一层 */
  stage: number; // 0 wood, 1 groove, 2 wear, 3 height/ink
  strokesVersion: number;
}

export class BlockEngine {
  private cache: CacheEntry | null = null;

  /** 增量重建：哪一层变了就从那一层往后重算，木纹层只在尺寸/木种/种子变化时重算 */
  async render(params: PlateParams, strokes: ManualStroke[], onProgress?: (pct: number) => void): Promise<EngineOutput> {
    const strokesVersion = strokes.length;
    const old = this.cache;
    const oldParams = old?.params;
    const woodChanged =
      !old ||
      oldParams!.length !== params.length ||
      oldParams!.width !== params.width ||
      oldParams!.species !== params.species ||
      oldParams!.thickness !== params.thickness ||
      oldParams!.seed !== params.seed;

    let entry: CacheEntry;
    if (woodChanged) {
      const fields = createFields(params);
      entry = { params: { ...params }, fields, stage: -1, strokesVersion: -1 };
      this.cache = entry;
    } else {
      entry = old!;
      entry.params = { ...params };
    }
    const f = entry.fields;
    const strokesChanged = entry.strokesVersion !== strokesVersion;

    if (entry.stage < 0) {
      onProgress?.(8);
      await yieldToUI();
      buildWoodLayer(f, params);
      entry.stage = 0;
    }
    onProgress?.(25);

    const grooveChanged =
      entry.stage < 1 ||
      (oldParams && oldParams.grooveDensity !== params.grooveDensity) ||
      (oldParams && oldParams.seed !== params.seed) ||
      strokesChanged;
    if (grooveChanged) {
      f.groove.fill(0);
      f.burr.fill(0);
      await yieldToUI();
      buildGrooveLayer(f, params, strokes);
      entry.stage = 1;
    }
    onProgress?.(55);

    const wearChanged =
      entry.stage < 2 || (oldParams && oldParams.wear !== params.wear) || strokesChanged;
    if (wearChanged) {
      f.wear.fill(0);
      await yieldToUI();
      buildWearLayer(f, params, strokes);
      entry.stage = 2;
    }
    onProgress?.(75);

    const inkChanged =
      entry.stage < 3 || entry.params.ink !== params.ink || entry.params.wear !== params.wear || wearChanged || grooveChanged;
    if (inkChanged) {
      buildHeightAndInk(f, params);
      entry.stage = 3;
    }
    entry.strokesVersion = strokesVersion;
    onProgress?.(92);
    await yieldToUI();

    const colorCanvas = compositeColor(f, params);
    const heightCanvas = compositeGray(f, (ff, i) => ff.height[i] + 0.5, -0.6, 1.1);
    const inkCanvas = compositeGray(f, (ff, i) => ff.ink[i], 0, 1);
    onProgress?.(100);

    return { colorCanvas, heightCanvas, inkCanvas, resX: f.resX, resY: f.resY };
  }

  /** 读取 mm 坐标处墨色深浅 0..1（用于笔刷旁的读数） */
  sampleInkAt(mmX: number, mmY: number): number {
    if (!this.cache || this.cache.stage < 3) return 0;
    const f = this.cache.fields;
    const { px, py } = mmToPx(f, mmX, mmY);
    if (px < 0 || py < 0 || px >= f.resX || py >= f.resY) return 0;
    return f.ink[py * f.resX + px];
  }

  /** 框选区域的平均墨色 */
  averageInkInRect(rect: RectMM): number {
    if (!this.cache || this.cache.stage < 3) return 0;
    const f = this.cache.fields;
    const p0 = mmToPx(f, rect.x0, rect.y0);
    const p1 = mmToPx(f, rect.x1, rect.y1);
    const x0 = Math.max(0, p0.px), y0 = Math.max(0, p0.py);
    const x1 = Math.min(f.resX - 1, p1.px), y1 = Math.min(f.resY - 1, p1.py);
    let sum = 0;
    let count = 0;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        sum += f.ink[py * f.resX + px];
        count++;
      }
    }
    return count ? sum / count : 0;
  }

  /** 框选区域内墨色标准差（沉积均匀度参考） */
  inkStdInRect(rect: RectMM): number {
    if (!this.cache || this.cache.stage < 3) return 0;
    const f = this.cache.fields;
    const p0 = mmToPx(f, rect.x0, rect.y0);
    const p1 = mmToPx(f, rect.x1, rect.y1);
    const x0 = Math.max(0, p0.px), y0 = Math.max(0, p0.py);
    const x1 = Math.min(f.resX - 1, p1.px), y1 = Math.min(f.resY - 1, p1.py);
    let sum = 0, sum2 = 0, count = 0;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const v = f.ink[py * f.resX + px];
        sum += v;
        sum2 += v * v;
        count++;
      }
    }
    if (!count) return 0;
    return Math.sqrt(Math.max(0, sum2 / count - (sum / count) ** 2));
  }

  get fields(): Fields | null {
    return this.cache?.fields ?? null;
  }

  /** mm -> 像素（视图层做覆盖层对齐用） */
  mmToPixel(mmX: number, mmY: number) {
    if (!this.cache) return { px: 0, py: 0 };
    return mmToPx(this.cache.fields, mmX, mmY);
  }

  pixelToMM(px: number, py: number) {
    if (!this.cache) return { x: 0, y: 0 };
    return pxToMM(this.cache.fields, px, py);
  }
}

export function woodLabel(species: PlateParams['species']): string {
  return WOOD_PRESETS[species].label;
}
