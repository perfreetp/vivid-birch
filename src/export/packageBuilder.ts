import type { SceneDocument, Shot } from '../state/schema';

/** 交付给虚拟制片团队的镜头包结构（版本化、自描述）。 */
export interface ShotPackage {
  schemaVersion: 1;
  exportedAt: string;
  coordinateSystem: {
    unit: 'metre';
    upAxis: 'Y';
    handedness: 'right';
    angleUnit: 'radian';
  };
  terrain: {
    kind: SceneDocument['terrain']['kind'];
    size: number;
    axisAngle: number;
    floorHalfWidth: number;
    heightmapRef: string | null;
    satelliteRef: string | null;
  };
  atmosphere: SceneDocument['atmosphere'];
  shots: ShotExport[];
}

export interface ShotExport {
  shotId: string;
  name: string;
  camera: {
    rigId: string;
    fov: number;
    path: Shot['keys'];
  };
  sun: Shot['sun'];
  fogLayers: Array<{
    layerId: string;
    name: string;
    order: number;
    band: SceneDocument['fogLayers'][string]['band'];
    density: number;
    color: SceneDocument['fogLayers'][string]['color'];
  }>;
  keyframes: string[];
}

/**
 * 纯函数：场景文档 → 镜头交付包。不碰引擎，可做 JSON 快照单测。
 * 每镜携带相机路径关键帧、光位快照、各层雾浓度与关键帧引用。
 */
export function buildShotPackage(
  doc: SceneDocument,
  exportedAt: string,
  keyframeBlobs: Record<string, Uint8Array> = {},
): ShotPackage {
  const shots: ShotExport[] = Object.values(doc.shots).map((shot) => {
    const rig = doc.cameras[shot.rigId];
    return {
      shotId: shot.id,
      name: shot.name,
      camera: {
        rigId: shot.rigId,
        fov: rig?.fov ?? 50,
        path: shot.keys,
      },
      sun: shot.sun,
      fogLayers: Object.values(doc.fogLayers)
        .sort((a, b) => a.order - b.order)
        .map((layer) => ({
          layerId: layer.id,
          name: layer.name,
          order: layer.order,
          band: layer.band,
          density: shot.fogDensities[layer.id] ?? layer.density,
          color: layer.color,
        })),
      keyframes: shot.keyframeRefs.filter((ref) => keyframeBlobs[ref] !== undefined),
    };
  });

  return {
    schemaVersion: 1,
    exportedAt,
    coordinateSystem: { unit: 'metre', upAxis: 'Y', handedness: 'right', angleUnit: 'radian' },
    terrain: {
      kind: doc.terrain.kind,
      size: doc.terrain.size,
      axisAngle: doc.terrain.procedural.axisAngle,
      floorHalfWidth: doc.terrain.procedural.floorHalfWidth,
      heightmapRef: doc.terrain.heightmapRef,
      satelliteRef: doc.terrain.satelliteRef,
    },
    atmosphere: doc.atmosphere,
    shots,
  };
}

/** 把当前光位/雾状态固化为一个镜头（不含关键帧，截图后再回填）。 */
export function snapshotShot(
  doc: SceneDocument,
  rigId: string,
  name: string,
  id: string,
): Shot {
  const fogDensities: Record<string, number> = {};
  for (const layer of Object.values(doc.fogLayers)) {
    fogDensities[layer.id] = layer.density;
  }
  const rig = doc.cameras[rigId];
  return {
    id,
    name,
    rigId,
    keys: rig
      ? [
          {
            t: 0,
            position: [...rig.position] as Shot['keys'][number]['position'],
            orientation: [...rig.orientation] as Shot['keys'][number]['orientation'],
            focusTarget: [...rig.focusTarget] as Shot['keys'][number]['focusTarget'],
          },
        ]
      : [],
    sun: {
      azimuth: doc.sun.azimuth,
      elevation: doc.sun.elevation,
      intensity: doc.sun.intensity,
    },
    fogDensities,
    keyframeRefs: [],
  };
}
