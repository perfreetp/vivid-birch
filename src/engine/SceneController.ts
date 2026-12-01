import {
  Color,
  Entity,
  LAYERID_DEPTH,
  LAYERID_SKYBOX,
  LAYERID_UI,
  LAYERID_WORLD,
  Vec3,
} from 'playcanvas';
import type { AppBase } from 'playcanvas';
import type { Store } from '../state/store';
import type {
  CameraRig,
  FogLayer,
  SceneDocument,
  VegetationBucketParams,
} from '../state/schema';
import { ProceduralValley } from '../domain/heightfield/proceduralValley';
import { ImportedHeightfield } from '../domain/heightfield/importedHeightfield';
import type { HeightField } from '../domain/heightfield/types';
import { contourLevels } from '../domain/analytics/contours';
import { ContourIndex, type RigSnapInfo } from '../domain/snapping/snap';
import { scatterVegetation, type PlantInstance } from '../domain/vegetation/scatter';
import { bootstrapEngine, type EngineHandle } from './bootstrap';
import { createLayers, type SceneLayers } from './layers';
import { TerrainAdapter } from './adapters/TerrainAdapter';
import { VegetationAdapter } from './adapters/VegetationAdapter';
import { FogLayerAdapter } from './adapters/FogLayerAdapter';
import { ShaftAdapter } from './adapters/ShaftAdapter';
import { SunRig } from './adapters/SunRig';
import { CameraRigAdapter } from './adapters/CameraRigAdapter';
import { AtmosphereAdapter } from './adapters/AtmosphereAdapter';
import { GizmoRenderer } from './picking/gizmos';
import { DragSession, type DragMode } from './picking/dragSession';
import type { SnapResult } from '../domain/snapping/snap';

export interface ControllerCallbacks {
  onStats?: (stats: { frameMs: number; drawCalls: number }) => void;
  onSnap?: (snap: SnapResult | null) => void;
}

/**
 * 唯一接触 AppBase 的门面：桥接 Store 文档与引擎实体，管理拖拽、吸附与生命周期。
 * Web Components 只与此类交互，绝不直接操作引擎。
 */
export class SceneController {
  private engine: EngineHandle | null = null;
  private app: AppBase | null = null;
  private layers: SceneLayers | null = null;
  private terrain: TerrainAdapter | null = null;
  private atmosphere: AtmosphereAdapter | null = null;
  private sunRig: SunRig | null = null;
  private shaft: ShaftAdapter | null = null;
  private gizmos: GizmoRenderer | null = null;

  private hf: HeightField | null = null;
  private contourIndex: ContourIndex | null = null;

  private readonly cameraAdapters = new Map<string, CameraRigAdapter>();
  private readonly fogAdapters = new Map<string, FogLayerAdapter>();
  private readonly vegAdapters = new Map<string, VegetationAdapter>();
  private readonly plantCache = new Map<string, PlantInstance[]>();

  private overviewCamera: Entity | null = null;
  private activeCameraId: string | null = null;
  private drag: DragSession | null = null;
  private dragMode: DragMode = 'none';
  private readonly sunDirection = new Vec3();
  private frameCount = 0;
  private frameMsAccum = 0;

  private constructor(
    private readonly store: Store,
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: ControllerCallbacks,
  ) {}

  static async create(
    store: Store,
    canvas: HTMLCanvasElement,
    callbacks: ControllerCallbacks = {},
  ): Promise<SceneController> {
    const controller = new SceneController(store, canvas, callbacks);
    await controller.init();
    return controller;
  }

  private async init(): Promise<void> {
    this.engine = await bootstrapEngine(this.canvas);
    this.app = this.engine.app;

    this.overviewCamera = new Entity('overview-camera');
    this.overviewCamera.addComponent('camera', {
      fov: 55,
      clearColor: new Color(0.55, 0.66, 0.78),
      nearClip: 0.5,
      farClip: 3000,
    });
    this.overviewCamera.setPosition(180, 200, 260);
    this.overviewCamera.lookAt(0, 0, 0);
    this.app.root.addChild(this.overviewCamera);
    this.layers = createLayers(this.app, this.overviewCamera.camera!);

    this.gizmos = new GizmoRenderer(this.app, this.layers);
    this.atmosphere = new AtmosphereAdapter(this.app);
    this.sunRig = new SunRig();
    this.app.root.addChild(this.sunRig.entity);
    this.shaft = new ShaftAdapter(this.app, new Vec3(0, 8, 0), this.layers);

    this.rebuildTerrain();
    this.syncAll();
    this.bindStore();
    this.bindLoop();
    this.bindPointer();
  }

  // ---- 地形与分析 -------------------------------------------------

  rebuildTerrain(): void {
    const doc = this.store.state;
    if (doc.terrain.kind === 'heightmap') {
      // 导入栅格由外部通过 replaceImportedHeightfield 注入；无注入时回退程序化
      this.hf = new ProceduralValley(doc.terrain.procedural);
    } else {
      this.hf = new ProceduralValley(doc.terrain.procedural);
    }
    if (!this.terrain) {
      this.terrain = new TerrainAdapter(this.app!, this.hf, doc.terrain.segments, this.layers!);
    } else {
      this.terrain.replaceHeightField(this.hf, doc.terrain.segments, null);
    }
    this.rebuildContours();
  }

  replaceImportedHeightfield(hf: ImportedHeightfield, satellite: null): void {
    this.hf = hf;
    this.terrain?.replaceHeightField(hf, this.store.state.terrain.segments, satellite);
    this.rebuildContours();
  }

  private rebuildContours(): void {
    if (!this.hf) return;
    const levels = contourLevels(this.hf, 7).map((l) => l.level);
    this.contourIndex = ContourIndex.build(this.hf, levels, 100);
  }

  get heightField(): HeightField | null {
    return this.hf;
  }

  // ---- 文档 → 引擎同步 --------------------------------------------

  private bindStore(): void {
    this.store.emitter.on('change', (change) => {
      this.applyChange(change.paths, change.origin);
    });
  }

  private syncAll(): void {
    const doc = this.store.state;
    this.atmosphere?.apply(doc.atmosphere);
    this.sunRig?.apply(doc.sun);
    this.syncCameras(doc);
    this.syncFogLayers(doc);
    this.syncVegetation(doc);
  }

  private applyChange(paths: string[], origin: 'local' | 'remote' | 'undo'): void {
    if (paths.length === 0) {
      this.syncAll();
      return;
    }
    const doc = this.store.state;
    const roots = new Set(paths.map((p) => p.split('.')[0]));
    if (roots.has('terrain')) this.rebuildTerrain();
    if (roots.has('atmosphere')) this.atmosphere?.apply(doc.atmosphere);
    if (roots.has('sun')) this.applySun(origin);
    if (roots.has('cameras')) this.syncCameras(doc);
    if (roots.has('fogLayers')) this.syncFogLayers(doc);
    if (roots.has('vegetation')) this.syncVegetation(doc);
  }

  private applySun(origin: 'local' | 'remote' | 'undo'): void {
    const sun = this.store.state.sun;
    // 本地拖拽中由瞬态 orient 接管；松手提交或远端变更才落到装配
    if (origin !== 'local' || this.dragMode !== 'sun') {
      this.sunRig?.apply(sun);
    }
    if (this.shaft) this.shaft.setVisible(sun.shaftEnabled);
  }

  private syncCameras(doc: SceneDocument): void {
    const seen = new Set<string>();
    for (const rig of Object.values(doc.cameras)) {
      seen.add(rig.id);
      const existing = this.cameraAdapters.get(rig.id);
      if (existing) existing.applyRig(rig);
      else this.addCamera(rig);
    }
    for (const [id, adapter] of this.cameraAdapters) {
      if (!seen.has(id)) {
        adapter.destroy();
        this.cameraAdapters.delete(id);
      }
    }
    if (this.activeCameraId && !this.cameraAdapters.has(this.activeCameraId)) {
      this.activeCameraId = null;
    }
  }

  private addCamera(rig: CameraRig): void {
    const adapter = new CameraRigAdapter(rig);
    this.app!.root.addChild(adapter.entity);
    this.app!.root.addChild(adapter.focusHandle);
    this.app!.root.addChild(adapter.moveHandle);
    this.cameraAdapters.set(rig.id, adapter);
  }

  private syncFogLayers(doc: SceneDocument): void {
    const seen = new Set<string>();
    for (const layer of Object.values(doc.fogLayers)) {
      seen.add(layer.id);
      const adapter = this.fogAdapters.get(layer.id);
      if (!adapter) {
        const created = new FogLayerAdapter(this.app!, layer, this.hf!, this.layers!);
        this.fogAdapters.set(layer.id, created);
      } else {
        adapter.setDensity(layer.density);
        adapter.setColor(layer.color);
        adapter.setOrder(layer.order);
        if (this.geometryChanged(adapter.layer, layer)) {
          adapter.rebuildGeometry(layer);
        }
      }
    }
    for (const [id, adapter] of this.fogAdapters) {
      if (!seen.has(id)) {
        adapter.destroy();
        this.fogAdapters.delete(id);
      }
    }
  }

  private geometryChanged(prev: FogLayer, next: FogLayer): boolean {
    return (
      prev.band.bottom !== next.band.bottom ||
      prev.band.top !== next.band.top ||
      JSON.stringify(prev.horizontalBounds) !== JSON.stringify(next.horizontalBounds) ||
      prev.conformToTerrain !== next.conformToTerrain
    );
  }

  private syncVegetation(doc: SceneDocument): void {
    const seen = new Set<string>();
    for (const params of Object.values(doc.vegetation)) {
      seen.add(params.id);
      if (this.vegAdapters.has(params.id)) continue;
      const plants = this.scatterPlants(params);
      const adapter = new VegetationAdapter(this.app!, params, plants, this.layers!);
      this.vegAdapters.set(params.id, adapter);
    }
    for (const [id, adapter] of this.vegAdapters) {
      if (!seen.has(id)) {
        adapter.destroy();
        this.vegAdapters.delete(id);
        this.plantCache.delete(id);
      }
    }
  }

  private scatterPlants(params: VegetationBucketParams): PlantInstance[] {
    const cached = this.plantCache.get(params.id);
    if (cached) return cached;
    const plants = scatterVegetation(this.hf!, {
      seed: params.seed,
      count: params.count,
      zone: params.zone,
      slopeRange: params.slopeRange,
      scaleRange: params.scaleRange,
    });
    this.plantCache.set(params.id, plants);
    return plants;
  }

  // ---- 相机切换 ---------------------------------------------------

  setActiveCamera(id: string | null): void {
    this.activeCameraId = id;
    const active = id ? this.cameraAdapters.get(id) : null;
    for (const adapter of this.cameraAdapters.values()) {
      adapter.entity.camera!.enabled = adapter === active;
    }
    if (this.overviewCamera) {
      this.overviewCamera.camera!.enabled = !active;
    }
  }

  get activeCameraEntity(): Entity {
    const active = this.activeCameraId ? this.cameraAdapters.get(this.activeCameraId) : null;
    return active?.entity ?? this.overviewCamera!;
  }

  // ---- 主循环：瞬态光位/光束/gizmo/统计 ----------------------------

  private bindLoop(): void {
    this.app!.on('update', (dt: number) => {
      this.frameMsAccum += dt * 1000;
      this.frameCount++;
      if (this.sunRig && this.shaft) {
        this.sunRig.shaftDirection(this.sunDirection);
        this.shaft.orientAlong(this.sunDirection);
      }
      if (this.frameCount % 30 === 0 && this.callbacks.onStats) {
        this.callbacks.onStats({
          frameMs: this.frameMsAccum / 30,
          drawCalls: this.app!.stats.drawCalls.total,
        });
        this.frameMsAccum = 0;
      }
    });
    this.app!.on('framerender', () => {
      this.gizmos?.clear();
      this.drawRigGizmos();
      this.gizmos?.flush();
    });
  }

  private drawRigGizmos(): void {
    if (!this.gizmos) return;
    const color = new Color(1, 0.85, 0.3);
    const focusColor = new Color(0.3, 0.9, 1);
    for (const adapter of this.cameraAdapters.values()) {
      const p = adapter.position;
      const f = adapter.focusHandle.getPosition();
      this.gizmos.addLine(p, f, focusColor);
      this.gizmos.addBox(f, 3, color);
    }
  }

  // ---- 指针拖拽 ---------------------------------------------------

  private bindPointer(): void {
    this.canvas.addEventListener('pointerdown', (ev) => this.onPointerDown(ev));
    this.canvas.addEventListener('pointermove', (ev) => this.drag?.move(ev.clientX, ev.clientY));
    window.addEventListener('pointerup', () => this.drag?.end());
  }

  beginDrag(mode: DragMode): void {
    this.dragMode = mode;
  }

  private onPointerDown(ev: PointerEvent): void {
    if (this.dragMode === 'none' || !this.contourIndex || !this.hf) return;
    const camera = this.activeCameraEntity.camera!;
    const rigs = (): RigSnapInfo[] =>
      [...this.cameraAdapters.values()].map((a) => ({
        id: a.rig.id,
        name: a.rig.name,
        position: [a.position.x, a.position.y, a.position.z] as [number, number, number],
      }));

    this.drag = new DragSession(
      this.canvas,
      camera,
      this.hf,
      this.contourIndex,
      rigs,
      {
        mode: this.dragMode,
        movingRigId: undefined,
        thresholds: { contour: 12, rig: 10 },
        enabled: { contour: true, rig: true },
        onMove: (point, snap) => this.handleTransientMove(point, snap),
        onCommit: (point, snap) => this.handleCommit(point, snap),
      },
    );
    this.drag.start(ev.clientX, ev.clientY);
  }

  private handleTransientMove(point: Vec3, snap: SnapResult): void {
    this.callbacks.onSnap?.(snap);
    if (this.dragMode === 'sun') {
      const sun = this.store.state.sun;
      // 用地表命中点反推方位角；高度角由 y 与场景尺度映射，保证光束实时跟随
      const azimuth = Math.atan2(-point.x, -point.z);
      const elevation = Math.max(
        0.04,
        Math.min(1.3, sun.elevation + (point.y - this.lastSunY) * 0.004),
      );
      this.lastSunY = point.y;
      this.sunRig?.orient(azimuth, elevation);
      this.pendingSun = { azimuth, elevation };
    } else if (this.dragMode === 'camera' && this.activeCameraId) {
      const adapter = this.cameraAdapters.get(this.activeCameraId);
      adapter?.setPosition(point);
      this.pendingCamera = point;
    }
  }

  private lastSunY = 0;
  private pendingSun: { azimuth: number; elevation: number } | null = null;
  private pendingCamera: Vec3 | null = null;

  private handleCommit(point: Vec3, snap: SnapResult): void {
    if (this.dragMode === 'sun' && this.pendingSun) {
      this.store.dispatch(
        [
          { path: 'sun.azimuth', value: this.pendingSun.azimuth },
          { path: 'sun.elevation', value: this.pendingSun.elevation },
        ],
        { label: 'drag-sun', coalesceKey: `sun-${Date.now()}` },
      );
      this.pendingSun = null;
    } else if (this.dragMode === 'camera' && this.activeCameraId && this.pendingCamera) {
      const id = this.activeCameraId;
      this.store.dispatch(
        [
          { path: `cameras.${id}.position`, value: [point.x, point.y, point.z] },
          {
            path: `cameras.${id}.snapLock`,
            value: snap.target ? { kind: snap.target.kind, targetId: snap.target.id } : null,
          },
        ],
        { label: 'drag-camera-rig' },
      );
      this.pendingCamera = null;
    }
    this.dragMode = 'none';
    this.drag = null;
    this.callbacks.onSnap?.(null);
  }

  // ---- 生命周期 ---------------------------------------------------

  get engineApp(): AppBase | null {
    return this.app;
  }

  resize(): void {
    this.app?.resizeCanvas();
  }

  destroy(): void {
    this.engine?.destroy();
    this.engine = null;
    this.app = null;
  }
}

// 层级常量在类型侧引用，确保树摇保留世界层语义
void LAYERID_WORLD;
void LAYERID_DEPTH;
void LAYERID_SKYBOX;
void LAYERID_UI;
