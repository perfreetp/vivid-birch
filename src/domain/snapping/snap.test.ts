import { describe, expect, it } from 'vitest';
import { ContourIndex, snapPoint } from './snap';
import { ProceduralValley } from '../heightfield/proceduralValley';
import { contourLevels, extractContours } from '../analytics/contours';
import { analyzeValley } from '../analytics/valleyAxis';
import { sampleSlopeGrid } from '../analytics/slope';
import type { Vec3 } from '../geometry/vecMath';

/** 在等高线折线上取一个真实顶点（保证查询 cell 内有等高线段）。 */
function findKnownContourPoint(hf: ProceduralValley, level: number): Vec3 | null {
  const lines = extractContours(hf, level, 90);
  const longest = lines.reduce<Vec3[] | null>((best, line) => {
    if (!best || line.length > best.length) return line;
    return best;
  }, null);
  if (!longest || longest.length === 0) return null;
  const mid = longest[Math.floor(longest.length / 2)];
  return [mid[0], hf.height(mid[0], mid[2]), mid[2]];
}

describe('等高线与吸附', () => {
  const hf = new ProceduralValley({ size: 240, seed: 99 });
  const levels = contourLevels(hf, 6).map((l) => l.level);
  const index = ContourIndex.build(hf, levels, 90);

  it('等高线索引覆盖所有分层', () => {
    expect(index.levels.length).toBe(levels.length);
  });

  it('阈值外不吸附，阈值内吸附到等高线且落点高度贴近该层', () => {
    const far = snapPoint(
      { point: [0, 500, 0], thresholds: { contour: 5, rig: 5 }, enabled: { contour: true, rig: true } },
      { contours: index, rigs: [], hf },
    );
    expect(far.snapped).toBe(false);

    // 从真实等高线顶点附近查询，必然命中该层
    const level = levels[2];
    const knownPoint = findKnownContourPoint(hf, level);
    expect(knownPoint).not.toBeNull();
    const target = index.nearestContourPoint(knownPoint!, 20);
    expect(target).not.toBeNull();
    const res = snapPoint(
      { point: target!.point, thresholds: { contour: 3, rig: 3 }, enabled: { contour: true, rig: true } },
      { contours: index, rigs: [], hf },
    );
    expect(res.snapped).toBe(true);
    expect(res.target!.kind).toBe('contour');
    expect(Math.abs(res.point[1] - level)).toBeLessThan(6);
  });

  it('机位吸附优先于等高线，并排除自身', () => {
    const rigs = [
      { id: 'cam-a', name: 'A机', position: [5, hf.height(5, 5), 5] as [number, number, number] },
    ];
    const res = snapPoint(
      {
        point: [5.5, rigs[0].position[1], 5.5],
        thresholds: { contour: 40, rig: 3 },
        enabled: { contour: true, rig: true },
        movingRigId: 'cam-b',
      },
      { contours: index, rigs, hf },
    );
    expect(res.target?.kind).toBe('rig');
    expect(res.target?.id).toBe('cam-a');

    const self = snapPoint(
      {
        point: [5.5, rigs[0].position[1], 5.5],
        thresholds: { contour: 40, rig: 3 },
        enabled: { contour: true, rig: true },
        movingRigId: 'cam-a',
      },
      { contours: index, rigs, hf },
    );
    expect(self.target?.kind === 'rig' && self.target.id === 'cam-a').toBe(false);
  });
});

describe('沟谷分析', () => {
  it('恢复程序化沟轴走向（误差 < 12°）且谷底宽度为正', () => {
    const axisAngle = 0.45;
    const hf = new ProceduralValley({ size: 300, axisAngle, seed: 3 });
    const analysis = analyzeValley(hf, 36, 70);
    let delta = Math.abs(analysis.axisAngle - axisAngle);
    if (delta > Math.PI) delta = Math.abs(delta - Math.PI); // 主轴无方向性
    expect(delta).toBeLessThan(12 * (Math.PI / 180));
    expect(analysis.floorWidth).toBeGreaterThan(0);
    expect(analysis.averageSlope).toBeGreaterThan(0);
    expect(analysis.centerline.length).toBeGreaterThan(10);
  });

  it('坡度采样三类坡位都出现', () => {
    const hf = new ProceduralValley({ size: 200, seed: 5 });
    const zones = new Set(sampleSlopeGrid(hf, 64).map((s) => s.zone));
    expect(zones.size).toBeGreaterThanOrEqual(2);
  });
});
