// 试印：内置一张确定性的墨线版纹样，与本版生成的墨色沉积层叠合到纸面上
import { mulberry32 } from './rng';

/** 生成墨线版纹样（模拟一块刻好文字/纹样的线版），尺寸与本版贴图一致 */
export function generateLinePattern(resX: number, resY: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = resX;
  canvas.height = resY;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  const rand = mulberry32(seed ^ 0x5a17);

  const mx = resX * 0.08;
  const my = resY * 0.1;
  const w = resX - mx * 2;
  const h = resY - my * 2;

  // 外框双线
  ctx.lineWidth = Math.max(2, resX * 0.006);
  ctx.strokeStyle = '#000';
  ctx.strokeRect(mx, my, w, h);
  ctx.lineWidth = Math.max(1, resX * 0.0025);
  ctx.strokeRect(mx + resX * 0.02, my + resX * 0.02, w - resX * 0.04, h - resX * 0.04);

  // 网格内的"文字块"：每个格子画横竖撇捺式折线，像古籍线刻
  const cols = 4;
  const rows = Math.max(2, Math.round(cols * (resY / resX)));
  const cw = w / cols;
  const ch = h / rows;
  ctx.lineCap = 'round';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = mx + c * cw;
      const cy = my + r * ch;
      const strokes = 4 + Math.floor(rand() * 3);
      for (let s = 0; s < strokes; s++) {
        const x0 = cx + rand() * cw * 0.7 + cw * 0.15;
        const y0 = cy + rand() * ch * 0.7 + ch * 0.15;
        const x1 = x0 + (rand() - 0.3) * cw * 0.5;
        const y1 = y0 + (rand() - 0.3) * ch * 0.5;
        const x2 = x1 + (rand() - 0.5) * cw * 0.4;
        const y2 = y1 + rand() * ch * 0.35;
        ctx.beginPath();
        ctx.lineWidth = Math.max(1.2, resX * 0.0035 * (0.7 + rand() * 0.6));
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(x1, y1, x2, y2);
        ctx.stroke();
      }
      // 偶尔的圆点（篆刻感）
      if (rand() > 0.7) {
        ctx.beginPath();
        ctx.arc(cx + cw * 0.5, cy + ch * 0.5, resX * 0.006, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return canvas;
}

export interface ProofOptions {
  /** 本版墨层不透明度 0..1 */
  inkOpacity: number;
  /** 墨线版不透明度 0..1 */
  lineOpacity: number;
}

/** 合成试印效果图：纸底 + 墨线版 + 本版墨色沉积 */
export function buildProofCanvas(
  resX: number,
  resY: number,
  inkCanvas: HTMLCanvasElement,
  lineCanvas: HTMLCanvasElement,
  opts: ProofOptions,
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = resX;
  out.height = resY;
  const ctx = out.getContext('2d')!;

  // 纸底：米白 + 轻微纸纹
  const paper = ctx.createLinearGradient(0, 0, resX, resY);
  paper.addColorStop(0, '#f3ead8');
  paper.addColorStop(1, '#e8dcc2');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, resX, resY);

  ctx.globalAlpha = opts.lineOpacity;
  ctx.drawImage(lineCanvas, 0, 0);
  ctx.globalAlpha = 1;

  // 本版墨层：用 multiply 让积墨压暗纸面、与墨线融合
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = opts.inkOpacity;
  ctx.drawImage(inkCanvas, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return out;
}
