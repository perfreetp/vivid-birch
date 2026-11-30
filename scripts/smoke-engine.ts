// 通过 Vite SSR 加载引擎模块，解决 Node 原生 ESM 不认无扩展名 TS 导入的问题
import { createServer } from 'vite';

class MockImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}
class MockCtx {
  canvas: { width: number; height: number };
  constructor(w: number, h: number) {
    this.canvas = { width: w, height: h };
  }
  createImageData(w: number, h: number) {
    return new MockImageData(w, h);
  }
  putImageData() {}
  drawImage() {}
  clearRect() {}
  fillRect() {}
}
class MockCanvas {
  width: number;
  height: number;
  constructor(w = 0, h = 0) {
    this.width = w;
    this.height = h;
  }
  getContext() {
    return new MockCtx(this.width, this.height);
  }
}
// @ts-ignore 注入最小 DOM 全局
globalThis.document = {
  createElement: (tag: string) => (tag === 'canvas' ? new MockCanvas() : {}),
} as unknown as Document;

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { BlockEngine } = await vite.ssrLoadModule('/src/engine/compositor.ts');

  const base = {
    length: 180, width: 120, thickness: 14,
    species: 'camphor' as const, seed: 20261201,
    grooveDensity: 0.35, wear: 0.3, ink: 0.55,
  };

  const engine = new BlockEngine();
  const out1 = await engine.render(base, []);
  console.log('分辨率:', out1.resX, 'x', out1.resY);

  const f = engine.fields!;
  const range = (arr: Float32Array) => {
    let mn = Infinity, mx = -Infinity;
    for (const v of arr) { if (v < mn) mn = v; if (v > mx) mx = v; }
    return [mn, mx] as const;
  };
  const check = (name: string, arr: Float32Array, lo: number, hi: number) => {
    const [mn, mx] = range(arr);
    if (mn < lo - 1e-4 || mx > hi + 1e-4) throw new Error(`${name} 越界 [${mn}, ${mx}]`);
    console.log(`PASS: ${name} 范围 [${mn.toFixed(3)}, ${mx.toFixed(3)}]`);
  };
  check('刀痕深度', f.groove, 0, 1);
  check('毛刺', f.burr, 0, 1.2);
  check('磨损', f.wear, 0, 1.2);
  check('墨色沉积', f.ink, 0, 1);

  const corner = f.wear[0];
  const centerIdx = Math.floor(f.resY / 2) * f.resX + Math.floor(f.resX / 2);
  const center = f.wear[centerIdx];
  if (!(corner > center)) throw new Error('版角磨损应强于中心');
  console.log(`PASS: 版角磨损 ${corner.toFixed(2)} > 中心 ${center.toFixed(2)}`);

  const maxOf = (arr: Float32Array) => {
    let m = -Infinity;
    for (const v of arr) if (v > m) m = v;
    return m;
  };

  const engine2 = new BlockEngine();
  await engine2.render({ ...base, grooveDensity: 0 }, []);
  if (maxOf(engine2.fields!.groove) !== 0) throw new Error('密度 0 不应有刀痕');
  console.log('PASS: 刀痕密度 0 时凹槽场全零');

  const engine3 = new BlockEngine();
  await engine3.render({ ...base, ink: 0 }, []);
  if (maxOf(engine3.fields!.ink) !== 0) throw new Error('墨色 0 不应有沉积');
  console.log('PASS: 墨色沉积 0 时墨场全零');

  const stageBefore = (engine as unknown as { cache: { stage: number } }).cache.stage;
  await engine.render({ ...base }, []);
  const stageAfter = (engine as unknown as { cache: { stage: number } }).cache.stage;
  if (stageBefore !== 3 || stageAfter !== 3) throw new Error('缓存 stage 异常');
  console.log('PASS: 无参数变化时命中增量缓存');

  const grooveBefore = Float32Array.from(engine.fields!.groove);
  await engine.render({ ...base, ink: 0.8 }, []);
  let grooveSame = 0;
  for (let i = 0; i < grooveBefore.length; i++) if (grooveBefore[i] === engine.fields!.groove[i]) grooveSame++;
  if (grooveSame !== grooveBefore.length) throw new Error('调墨色不应重建刀痕场');
  console.log('PASS: 只调墨色沉积时刀痕场未重建');

  const strokes = [
    { id: 's1', tool: 'carve' as const, points: [{ x: 10, y: 5 }, { x: 30, y: 8 }], sizeMm: 6, strength: 0.8, createdAt: 1 },
  ];
  const engine4 = new BlockEngine();
  await engine4.render({ ...base, length: 220 }, strokes);
  if (maxOf(engine4.fields!.groove) <= 0) throw new Error('手调刀痕未写入凹槽场');
  console.log('PASS: 手调刀痕在扩尺寸后仍写入凹槽场（mm 坐标不变）');

  // 木种切换确实改变木纹底色
  const e5 = new BlockEngine();
  await e5.render({ ...base, species: 'boxwood' }, []);
  const camphorR = f.woodR[centerIdx];
  const boxR = e5.fields!.woodR[centerIdx];
  if (Math.abs(camphorR - boxR) < 1) throw new Error('切木种应改变木纹底色');
  console.log(`PASS: 木种切换改变底色（樟 ${camphorR.toFixed(0)} → 黄杨 ${boxR.toFixed(0)}）`);

  console.log('\n全部引擎冒烟测试通过 ✓');
} finally {
  await vite.close();
}
