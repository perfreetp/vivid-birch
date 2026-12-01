import type { HLC } from '../domain/hlc';
import type { Vec3, Quat } from '../domain/geometry/vecMath';
import { DEFAULT_VALLEY_PARAMS, type ProceduralValleyParams } from '../domain/heightfield/proceduralValley';

export type Role = 'supervisor' | 'compositor';

export interface SessionOrigin {
  sessionId: string;
  role: Role;
}

/** 字段级写：path 为点路径（map key 与数组下标混排），value===DELETE_TOKEN 表示删除。 */
export interface FieldWrite {
  path: string;
  value: unknown;
  hlc: HLC;
}

export interface Command {
  id: string;
  origin: SessionOrigin;
  base: HLC;
  writes: FieldWrite[];
  label: string;
  /** 拖拽等高频编辑携带相同 key 时，在历史中合并为单步。 */
  coalesceKey?: string;
}

export type TransportMessage =
  | { type: 'delta'; command: Command }
  | { type: 'snapshot-req'; from: SessionOrigin }
  | { type: 'snapshot'; document: SceneDocument; clocks: Record<string, HLC>; from: SessionOrigin }
  | { type: 'presence'; peer: PresenceState };

export interface PresenceState {
  sessionId: string;
  role: Role;
  selection: string | null;
  ts: number;
}

export interface CameraRig {
  id: string;
  name: string;
  position: Vec3;
  orientation: Quat;
  fov: number;
  moveDirection: Vec3;
  focusTarget: Vec3;
  snapLock: { kind: 'contour' | 'rig'; targetId: string } | null;
}

export interface SunState {
  azimuth: number;
  elevation: number;
  intensity: number;
  color: Vec3;
  castShadows: boolean;
  shaftEnabled: boolean;
}

export interface FogBand {
  bottom: number;
  top: number;
}

export interface FogLayer {
  id: string;
  name: string;
  order: number;
  band: FogBand;
  horizontalBounds: { cx: number; cz: number; rx: number; rz: number };
  density: number;
  color: Vec3;
  conformToTerrain: boolean;
}

export interface VegetationBucketParams {
  id: string;
  speciesId: string;
  zone: 'crest' | 'slope' | 'valleyFloor';
  seed: number;
  count: number;
  slopeRange: [number, number];
  scaleRange: [number, number];
  castShadows: boolean;
}

export interface CameraKey {
  t: number;
  position: Vec3;
  orientation: Quat;
  focusTarget: Vec3;
}

export interface Shot {
  id: string;
  name: string;
  rigId: string;
  keys: CameraKey[];
  sun: { azimuth: number; elevation: number; intensity: number };
  fogDensities: Record<string, number>;
  keyframeRefs: string[];
}

export interface AssetMeta {
  id: string;
  kind: 'heightmap' | 'satellite' | 'keyframe';
  mime: string;
  size: number;
  hash: string;
}

export interface TerrainState {
  kind: 'procedural' | 'heightmap';
  size: number;
  segments: number;
  procedural: ProceduralValleyParams;
  heightmapRef: string | null;
  satelliteRef: string | null;
  analyticsRevision: number;
}

export interface AtmosphereState {
  fogType: 'FOG_NONE' | 'FOG_EXP' | 'FOG_EXP2' | 'FOG_LINEAR';
  fogDensity: number;
  fogColor: Vec3;
}

export interface SceneDocument {
  schemaVersion: 1;
  sceneId: string;
  revision: number;
  terrain: TerrainState;
  atmosphere: AtmosphereState;
  cameras: Record<string, CameraRig>;
  sun: SunState;
  fogLayers: Record<string, FogLayer>;
  vegetation: Record<string, VegetationBucketParams>;
  shots: Record<string, Shot>;
  assets: Record<string, AssetMeta>;
}

export const DELETE_TOKEN = Symbol('field-delete');

export function uid(prefix = 'id'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}

export function createDefaultDocument(sceneId = uid('scene')): SceneDocument {
  return {
    schemaVersion: 1,
    sceneId,
    revision: 0,
    terrain: {
      kind: 'procedural',
      size: DEFAULT_VALLEY_PARAMS.size,
      segments: 160,
      procedural: { ...DEFAULT_VALLEY_PARAMS },
      heightmapRef: null,
      satelliteRef: null,
      analyticsRevision: 0,
    },
    atmosphere: {
      fogType: 'FOG_EXP2',
      fogDensity: 0.0016,
      fogColor: [0.72, 0.78, 0.86],
    },
    cameras: {},
    sun: {
      azimuth: 2.35,
      elevation: 0.22,
      intensity: 3.2,
      color: [1.0, 0.86, 0.66],
      castShadows: true,
      shaftEnabled: true,
    },
    fogLayers: {},
    vegetation: {},
    shots: {},
    assets: {},
  };
}
