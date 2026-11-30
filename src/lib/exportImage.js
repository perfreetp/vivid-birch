import * as PIXI from 'pixi.js';
import { CLASS_DEFS, classifyFactory, countByClass, fmtAcc, hex } from './colors.js';
import { buildClassGraphics, buildRasterSprite } from './render.js';

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// 导出：着色图 + 图例 + 分级说明（PNG 底图 + TXT 说明）
export function exportMapImage(app, network, thresholds, kind, version) {
  const classify = classifyFactory(thresholds);
  const counts = countByClass(network.segs, classify);
  const { bbox } = network;

  const W = 2600;
  const mapH = Math.round(W * (bbox.h / bbox.w));

  // 离屏重绘整幅流域（与当前视口无关，始终出全图）
  const root = new PIXI.Container();
  const bg = new PIXI.Graphics();
  bg.beginFill(0xf7f5ef).drawRect(bbox.x0, bbox.y0, bbox.w, bbox.h).endFill();
  root.addChild(bg);
  const raster = buildRasterSprite(network);
  if (raster) root.addChild(raster);
  root.addChild(buildClassGraphics(network.segs, classify));
  const scale = W / bbox.w;
  root.scale.set(scale);
  root.position.set(-bbox.x0 * scale, -bbox.y0 * scale);
  // generateTexture 会用临时矩阵替换传入对象的变换，需再包一层父容器
  const wrapper = new PIXI.Container();
  wrapper.addChild(root);
  const rt = app.renderer.generateTexture(wrapper, { region: new PIXI.Rectangle(0, 0, W, mapH) });
  const mapCanvas = app.renderer.extract.canvas(rt);

  // 合成：标题 + 图 + 图例 + 分级说明
  const headerH = 150, footerH = 360;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = headerH + mapH + footerH;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(mapCanvas, 0, headerH);
  ctx.strokeStyle = '#8a97a5';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, cv.width - 12, cv.height - 12);

  ctx.fillStyle = '#12325b';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 56px "Microsoft YaHei", sans-serif';
  ctx.fillText(`澜江流域河网汇流分级着色图（${kind}）`, 40, 30);
  ctx.font = '30px "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#4a5a6a';
  const date = new Date().toISOString().slice(0, 10);
  ctx.fillText(`版本 v${version} · 河段 ${network.segs.length.toLocaleString()} 条 · 编制日期 ${date}`, 40, 100);

  let y = headerH + mapH + 24;
  ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#12325b';
  ctx.fillText('图例与分级说明', 40, y);
  y += 52;
  ctx.font = '28px "Microsoft YaHei", sans-serif';
  const rangeText = i => {
    const t = thresholds;
    if (i === 0) return `汇流累积量 < ${fmtAcc(t[0])}`;
    if (i === 4) return `汇流累积量 ≥ ${fmtAcc(t[3])}`;
    return `${fmtAcc(t[i - 1])} ≤ 汇流累积量 < ${fmtAcc(t[i])}`;
  };
  for (let i = CLASS_DEFS.length - 1; i >= 0; i--) {
    const def = CLASS_DEFS[i];
    ctx.strokeStyle = hex(def.color);
    ctx.lineWidth = 4 + i * 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(50, y + 16);
    ctx.lineTo(170, y + 16);
    ctx.stroke();
    ctx.fillStyle = '#22303f';
    ctx.fillText(`${def.label}　${rangeText(i)}　共 ${counts[i].toLocaleString()} 条`, 200, y);
    y += 44;
  }
  ctx.fillStyle = '#4a5a6a';
  ctx.font = '24px "Microsoft YaHei", sans-serif';
  ctx.fillText('分级方法：Strahler 河流分级 + 汇流累积量阈值修正；数据：测绘流向栅格 / 汇流累积量栅格（模拟）。', 40, y + 8);
  ctx.fillText(`用途：${kind}。编制：流域调度值班室。`, 40, y + 44);

  // toBlob 在部分环境（无头/省电渲染）下回调不可靠，用同步 toDataURL
  const a = document.createElement('a');
  a.href = cv.toDataURL('image/png');
  a.download = `澜江流域河网分级着色图_${kind}_v${version}.png`;
  a.click();

  // 分级说明 TXT
  const lines = [
    `澜江流域河网汇流分级说明（${kind}）`,
    `版本：v${version}　编制日期：${date}　河段总数：${network.segs.length}`,
    '',
    '一、分级方法',
    '  1. 由测绘流向栅格提取河网拓扑，计算每条河段的汇流累积量（上游河段总数）。',
    '  2. 按 Strahler 分级确定初始级别，再以汇流累积量阈值修正着色分级。',
    '  3. 分水线附近色阶跳跃可通过调整阈值整体重着色，历史版本可回退对比。',
    '',
    '二、分级阈值与色阶（干流最重，逐级变浅）'
  ];
  for (let i = CLASS_DEFS.length - 1; i >= 0; i--) {
    const def = CLASS_DEFS[i];
    lines.push(`  ${def.label}：${rangeText(i)}，颜色 ${hex(def.color)}，共 ${counts[i]} 条`);
  }
  lines.push('', '三、用途', `  本图作为${kind}使用，配套图例见同名 PNG 图幅。`);
  download(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }), `分级说明_${kind}_v${version}.txt`);

  rt.destroy(true);
  wrapper.destroy({ children: true });
}
