import { describe, expect, it } from 'vitest';
import { buildShotPackage, snapshotShot } from './packageBuilder';
import { createDefaultDocument, uid } from '../state/schema';

describe('镜头交付包构建', () => {
  it('纯函数输出自描述结构，含光位与各层雾浓度', () => {
    const doc = createDefaultDocument('scene-x');
    doc.cameras['cam1'] = {
      id: 'cam1',
      name: '谷口主机',
      position: [10, 20, 30],
      orientation: [0, 0, 0, 1],
      fov: 42,
      moveDirection: [0, 0, 1],
      focusTarget: [0, 0, 0],
      snapLock: null,
    };
    doc.fogLayers['f1'] = {
      id: 'f1',
      name: '谷底雾',
      order: 0,
      band: { bottom: 0, top: 10 },
      horizontalBounds: { cx: 0, cz: 0, rx: 60, rz: 60 },
      density: 0.35,
      color: [1, 1, 1],
      conformToTerrain: true,
    };
    doc.fogLayers['f2'] = {
      id: 'f2',
      name: '坡腰雾',
      order: 1,
      band: { bottom: 12, top: 24 },
      horizontalBounds: { cx: 0, cz: 0, rx: 90, rz: 90 },
      density: 0.18,
      color: [0.9, 0.95, 1],
      conformToTerrain: true,
    };

    const shot = snapshotShot(doc, 'cam1', 'S01 谷口逆光', uid('shot'));
    doc.shots[shot.id] = shot;
    const pkg = buildShotPackage(doc, '2026-12-02T00:00:00Z');

    expect(pkg.schemaVersion).toBe(1);
    expect(pkg.coordinateSystem.upAxis).toBe('Y');
    expect(pkg.shots).toHaveLength(1);
    const exported = pkg.shots[0];
    expect(exported.sun.azimuth).toBe(doc.sun.azimuth);
    expect(exported.fogLayers).toHaveLength(2);
    expect(exported.fogLayers[0].order).toBe(0);
    expect(exported.fogLayers[0].density).toBeCloseTo(0.35);
    expect(exported.camera.path[0].position).toEqual([10, 20, 30]);
    // JSON 可序列化（交付前置条件）
    expect(() => JSON.stringify(pkg)).not.toThrow();
  });

  it('无相机时路径为空数组且不抛错', () => {
    const doc = createDefaultDocument('scene-y');
    const shot = snapshotShot(doc, 'missing', '空镜', uid('shot'));
    doc.shots[shot.id] = shot;
    const pkg = buildShotPackage(doc, '2026-12-02');
    expect(pkg.shots[0].camera.path).toEqual([]);
  });
});
