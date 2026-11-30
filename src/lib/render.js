import * as PIXI from 'pixi.js';
import { CLASS_DEFS } from './colors.js';

// 把全部河段按分级画进 5 个 Graphics（每级一个，共享线型，单次绘制调用）
export function buildClassGraphics(segs, classify) {
  const container = new PIXI.Container();
  const gs = CLASS_DEFS.map(def => {
    const g = new PIXI.Graphics();
    g.lineStyle({ width: def.width, color: def.color, alpha: 1, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
    container.addChild(g);
    return g;
  });
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const g = gs[classify(s.acc)];
    const p = s.pts;
    g.moveTo(p[0].x, p[0].y);
    for (let j = 1; j < p.length; j++) g.lineTo(p[j].x, p[j].y);
  }
  container.zIndex = 2;
  return container;
}

// 汇流累积量栅格 → 底图晕渲（模拟测绘栅格成果）
export function buildRasterSprite(network) {
  const { raster, bbox } = network;
  if (!raster) return null;
  const cv = document.createElement('canvas');
  cv.width = raster.w; cv.height = raster.h;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(raster.w, raster.h);
  let max = 1;
  for (let i = 0; i < raster.acc.length; i++) if (raster.acc[i] > max) max = raster.acc[i];
  const lmax = Math.log10(max + 1);
  for (let i = 0; i < raster.acc.length; i++) {
    const t = Math.log10(raster.acc[i] + 1) / lmax;
    img.data[i * 4] = 236 - 64 * t;
    img.data[i * 4 + 1] = 241 - 76 * t;
    img.data[i * 4 + 2] = 238 - 34 * t;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const sp = new PIXI.Sprite(PIXI.Texture.from(cv));
  sp.position.set(bbox.x0, bbox.y0);
  sp.width = bbox.w; sp.height = bbox.h;
  sp.alpha = 0.55;
  sp.zIndex = 1;
  return sp;
}
