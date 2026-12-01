import {
  PIXELFORMAT_RGBA8,
  RenderTarget,
  Texture,
  type AppBase,
  type CameraComponent,
} from 'playcanvas';
import { zlibSync } from 'fflate';

export interface CapturedFrame {
  width: number;
  height: number;
  pngBytes: Uint8Array;
}

/**
 * 关键帧截图：渲染到离屏 RenderTarget，Texture.read() 异步回读。
 * 不用 canvas.toDataURL（preserveDrawingBuffer 默认关闭且会强制同步停顿）。
 */
export async function captureFrame(
  app: AppBase,
  camera: CameraComponent,
  width: number,
  height: number,
): Promise<CapturedFrame> {
  const device = app.graphicsDevice;
  const colorTexture = new Texture(device, {
    width,
    height,
    format: PIXELFORMAT_RGBA8,
    mipmaps: false,
  });
  const renderTarget = new RenderTarget({
    colorBuffer: colorTexture,
    depth: true,
    samples: 1,
  });

  const previous = camera.renderTarget;
  camera.renderTarget = renderTarget;
  app.autoRender = false;
  app.renderNextFrame = true;
  await new Promise<void>((resolve) => {
    const handler = () => {
      app.off('framerender', handler);
      resolve();
    };
    app.on('framerender', handler);
  });

  const pixels = (await colorTexture.read(0, 0, width, height, {
    renderTarget,
  })) as Uint8Array;
  camera.renderTarget = previous;
  app.autoRender = true;
  renderTarget.destroy();
  colorTexture.destroy();

  return { width, height, pngBytes: encodePng(pixels, width, height) };
}

/** 极简 PNG 编码（RGBA8，无压缩级别调优，仅用于关键帧交付）。 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 极简 PNG 编码（RGBA8，无压缩级别调优，仅用于关键帧交付）。 */
function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }
  const deflated = zlibSync(raw, { level: 6 });

  const chunks: Uint8Array[] = [];
  const u32 = (value: number) =>
    new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
  const chunk = (type: string, data: Uint8Array) => {
    const typeBytes = new TextEncoder().encode(type);
    const len = u32(data.length);
    const crcInput = new Uint8Array(typeBytes.length + data.length);
    crcInput.set(typeBytes, 0);
    crcInput.set(data, typeBytes.length);
    const crc = u32(crc32(crcInput));
    chunks.push(len, typeBytes, data, crc);
  };

  chunks.push(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  chunk('IHDR', ihdr);
  chunk('IDAT', deflated);
  chunk('IEND', new Uint8Array(0));

  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
