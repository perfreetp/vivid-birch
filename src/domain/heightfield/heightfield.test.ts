import { describe, expect, it } from 'vitest';
import { ProceduralValley } from './proceduralValley';
import { raycastHeightfield } from './raycast';
import type { HeightField } from './types';

describe('ProceduralValley', () => {
  const hf = new ProceduralValley({ size: 200, seed: 42 });

  it('确定性：同种子同坐标高度一致', () => {
    expect(hf.height(10, -20)).toBe(hf.height(10, -20));
    const hf2 = new ProceduralValley({ size: 200, seed: 42 });
    expect(hf2.height(10, -20)).toBe(hf.height(10, -20));
  });

  it('谷底低于两侧坡顶', () => {
    const center = hf.height(0, 0);
    const edge = hf.height(hf.bounds.maxX * 0.9, hf.bounds.maxZ * 0.9);
    expect(edge).toBeGreaterThan(center);
  });

  it('法线为单位向量且朝上', () => {
    const n = hf.normal(12, 7);
    expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 5);
    expect(n[1]).toBeGreaterThan(0);
  });

  it('高度范围有效', () => {
    expect(hf.heightRange.max).toBeGreaterThan(hf.heightRange.min);
  });
});

describe('raycastHeightfield', () => {
  // 解析斜面 h(x,z) = 0.5x + 0.25z + 2
  const plane: HeightField = {
    bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
    heightRange: { min: -75, max: 75 },
    height: (x, z) => 0.5 * x + 0.25 * z + 2,
    normal: () => {
      const v = [-0.5, 1, -0.25];
      const l = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / l, v[1] / l, v[2] / l];
    },
  };

  it('垂直向下射线命中解析斜面', () => {
    const hit = raycastHeightfield(plane, { origin: [10, 50, 4], direction: [0, -1, 0] });
    expect(hit).not.toBeNull();
    const expectedY = plane.height(10, 4);
    expect(hit!.point[1]).toBeCloseTo(expectedY, 4);
    expect(hit!.point[0]).toBeCloseTo(10, 4);
    expect(hit!.point[2]).toBeCloseTo(4, 4);
  });

  it('斜射线命中点在地表上', () => {
    const hit = raycastHeightfield(plane, { origin: [-40, 30, 10], direction: [1, -0.4, 0.2] });
    expect(hit).not.toBeNull();
    expect(hit!.point[1]).toBeCloseTo(plane.height(hit!.point[0], hit!.point[2]), 3);
  });

  it('朝上发射且无穿越返回 null', () => {
    const hit = raycastHeightfield(plane, { origin: [0, -50, 0], direction: [0, 1, 0] });
    expect(hit).toBeNull();
  });

  it('程序化沟谷射线命中后法线归一', () => {
    const hf = new ProceduralValley({ size: 200, seed: 7 });
    const hit = raycastHeightfield(hf, { origin: [0, 200, 0], direction: [0.1, -1, 0.05] });
    expect(hit).not.toBeNull();
    expect(Math.hypot(...hit!.normal)).toBeCloseTo(1, 5);
    expect(hit!.point[1]).toBeCloseTo(hf.height(hit!.point[0], hit!.point[2]), 2);
  });
});
