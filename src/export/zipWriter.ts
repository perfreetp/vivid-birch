import { zipSync, type Zippable } from 'fflate';
import type { ShotPackage } from './packageBuilder';

export interface ZipResult {
  bytes: Uint8Array;
  entries: string[];
}

/** 同步组装交付 zip：场景 JSON + 每镜关键帧 PNG。纯数据处理，可在 worker 中运行。 */
export function buildDeliveryZip(
  shotPackage: ShotPackage,
  keyframes: Record<string, Uint8Array>,
): ZipResult {
  const files: Zippable = {
    'scene-package.json': new TextEncoder().encode(JSON.stringify(shotPackage, null, 2)),
  };
  const entries = ['scene-package.json'];

  for (const shot of shotPackage.shots) {
    for (const ref of shot.keyframes) {
      const png = keyframes[ref];
      if (!png) continue;
      const name = `keyframes/${shot.shotId}/${ref}.png`;
      files[name] = png;
      entries.push(name);
    }
  }

  return { bytes: zipSync(files, { level: 6 }), entries };
}
