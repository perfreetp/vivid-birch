// Babylon 3D 视图：渲染版块、拾取转 mm 坐标、框选/笔刷交互覆盖层
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';
import { Scene } from '@babylonjs/core/scene';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ManualTool, RectMM } from '../engine/types';

export interface ViewerCallbacks {
  /** 笔刷经过（拖动中持续回调，mm 坐标 + 累积折线） */
  onPaint?: (points: { x: number; y: number }[], rect: RectMM | null) => void;
  /** 一次笔触结束 */
  onStrokeEnd?: (points: { x: number; y: number }[]) => void;
  /** 框选结束 */
  onSelectRect?: (rect: RectMM) => void;
  /** 指针移动（用于墨色读数） */
  onHover?: (mm: { x: number; y: number } | null) => void;
}

export type InteractionMode = 'orbit' | 'select' | ManualTool;

export class BabylonViewer {
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private block!: Mesh;
  private overlayMesh!: Mesh;
  private topTexture!: DynamicTexture;
  private overlay!: DynamicTexture;
  private topMat!: StandardMaterial;
  private length = 1;
  private width = 1;
  private thickness = 1;
  private mode: InteractionMode = 'orbit';
  private brushSizeMm = 6;
  private callbacks: ViewerCallbacks = {};
  private painting = false;
  private strokePoints: { x: number; y: number }[] = [];
  private dragStart: { x: number; y: number } | null = null;
  private hoverMM: { x: number; y: number } | null = null;
  private selectingRect: RectMM | null = null;
  private activeRect: RectMM | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.09, 0.09, 0.11, 1);
    this.camera = new ArcRotateCamera('cam', -Math.PI / 2, Math.PI / 3.2, 260, Vector3.Zero(), this.scene);
    this.camera.attachControl(canvas, true);
    this.camera.lowerRadiusLimit = 60;
    this.camera.upperRadiusLimit = 900;
    this.camera.panningSensibility = 40;
    this.camera.wheelPrecision = 6;

    new HemisphericLight('light', new Vector3(0.2, 1, 0.4), this.scene);
    this.buildBlock(150, 100, 12);
    this.bindPointer();
    this.engine.runRenderLoop(() => this.scene.render());
    this.onResize = () => this.engine.resize();
    window.addEventListener('resize', this.onResize);
  }

  private onResize: () => void = () => {};

  private buildBlock(length: number, width: number, thickness: number): void {
    this.block?.dispose();
    this.length = length;
    this.width = width;
    this.thickness = thickness;

    // box 面序: +X,-X,+Y(顶),-Y(底),+Z,-Z
    this.block = MeshBuilder.CreateBox('block', { width: length, height: thickness, depth: width }, this.scene);
    this.block.position.y = thickness / 2;

    const sideMat = new StandardMaterial('side', this.scene);
    sideMat.diffuseColor = new Color3(0.42, 0.28, 0.16);
    sideMat.specularColor = new Color3(0.08, 0.06, 0.04);

    this.topMat = new StandardMaterial('top', this.scene);
    this.topMat.specularColor = new Color3(0.12, 0.1, 0.08);
    this.topTexture = new DynamicTexture('topTex', { width: 512, height: 512 }, this.scene, false);
    this.topMat.diffuseTexture = this.topTexture;
    this.topMat.bumpTexture = this.topTexture;
    this.topMat.bumpTexture.level = 0.35;

    const mat = new MultiMaterial('mm', this.scene);
    mat.subMaterials.push(sideMat, sideMat, this.topMat, sideMat, sideMat, sideMat);
    this.block.material = mat; // CreateBox 已按 6 个面建好 SubMesh，面序 +X,-X,+Y(顶),-Y,+Z,-Z

    // 交互覆盖层：薄平面贴在顶面上方（不参与拾取，避免挡住版块射线）
    this.overlayMesh?.dispose();
    const ov = MeshBuilder.CreatePlane('overlay', { width: length, height: width }, this.scene);
    ov.rotation.x = -Math.PI / 2;
    ov.position.y = thickness + 0.4;
    ov.isPickable = false;
    this.overlay = new DynamicTexture('overlay', { width: 1024, height: Math.max(128, Math.round((1024 * width) / length)) }, this.scene, true);
    this.overlay.hasAlpha = true;
    const ovMat = new StandardMaterial('ovMat', this.scene);
    ovMat.diffuseTexture = this.overlay;
    ovMat.emissiveTexture = this.overlay;
    ovMat.opacityTexture = this.overlay;
    ovMat.diffuseColor = new Color3(1, 1, 1);
    ovMat.specularColor = new Color3(0, 0, 0);
    ovMat.backFaceCulling = false;
    ov.material = ovMat;
    this.clearOverlay();
    this.frameCamera();
  }

  private frameCamera(): void {
    const radius = Math.max(this.length, this.width) * 1.5;
    this.camera.radius = radius;
    this.camera.setTarget(Vector3.Zero());
  }

  /** 更新版块尺寸（重建网格，覆盖层按新比例） */
  setDimensions(length: number, width: number, thickness: number): void {
    if (length === this.length && width === this.width && thickness === this.thickness) return;
    this.buildBlock(length, width, thickness);
  }

  /** 用引擎输出的 Canvas 更新顶面贴图（含凹凸） */
  updateTopTexture(source: HTMLCanvasElement): void {
    const ctx = this.topTexture.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, this.topTexture.getSize().width, this.topTexture.getSize().height);
    ctx.drawImage(source, 0, 0, this.topTexture.getSize().width, this.topTexture.getSize().height);
    this.topTexture.update();
    if (this.topMat.bumpTexture) this.topMat.bumpTexture.level = 0.4;
  }

  setMode(mode: InteractionMode): void {
    this.mode = mode;
    this.canvas.style.cursor = mode === 'orbit' ? 'grab' : 'crosshair';
    const pointers = this.camera.inputs.attached.pointers as unknown as { buttons: number[] } | null;
    if (pointers) {
      // 交互模式下左键留给框选/笔刷，相机仅响应右键(2)与中键(1)
      pointers.buttons = mode === 'orbit' ? [0, 1, 2] : [1, 2];
    }
    if (mode === 'orbit') {
      this.activeRect = null;
      this.clearOverlay();
    }
  }

  setBrushSize(mm: number): void {
    this.brushSizeMm = mm;
    this.drawOverlay();
  }

  setActiveRect(rect: RectMM | null): void {
    this.activeRect = rect;
    this.drawOverlay();
  }

  setCallbacks(cb: ViewerCallbacks): void {
    this.callbacks = cb;
  }

  /** 射线拾取顶面 -> mm 坐标（原点版块中心，x 沿长边） */
  private pickMM(): { x: number; y: number } | null {
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m === this.block);
    if (!pick?.hit || !pick.getTextureCoordinates) return null;
    const uv = pick.getTextureCoordinates();
    if (!uv) return null;
    // Babylon box 顶面 UV: u 沿 +X(长边), v 沿 -Z(短边)
    const x = (uv.x - 0.5) * this.length;
    const y = (0.5 - uv.y) * this.width;
    return { x, y };
  }

  private bindPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      const evt = info.event as PointerEvent;
      if (info.type === PointerEventTypes.POINTERMOVE) {
        const mm = this.pickMM();
        this.hoverMM = mm;
        this.callbacks.onHover?.(mm);
        if (this.painting && mm) {
          const last = this.strokePoints[this.strokePoints.length - 1];
          if (!last || Math.hypot(mm.x - last.x, mm.y - last.y) > this.brushSizeMm * 0.25) {
            this.strokePoints.push(mm);
            this.callbacks.onPaint?.(this.strokePoints, this.activeRect);
          }
        } else if (this.dragStart && mm && this.mode === 'select') {
          this.selectingRect = {
            x0: Math.min(this.dragStart.x, mm.x),
            y0: Math.min(this.dragStart.y, mm.y),
            x1: Math.max(this.dragStart.x, mm.x),
            y1: Math.max(this.dragStart.y, mm.y),
          };
        }
        this.drawOverlay();
      }
      if (info.type === PointerEventTypes.POINTERDOWN && evt.button === 0 && this.mode !== 'orbit') {
        const mm = this.pickMM();
        if (!mm) return;
        this.dragStart = mm;
        if (this.mode === 'select') {
          this.selectingRect = { x0: mm.x, y0: mm.y, x1: mm.x, y1: mm.y };
        } else {
          this.painting = true;
          this.strokePoints = [mm];
        }
      }
      if (info.type === PointerEventTypes.POINTERUP && evt.button === 0) {
        if (this.painting && this.strokePoints.length > 0) {
          this.callbacks.onStrokeEnd?.(this.strokePoints);
        }
        if (this.selectingRect && this.dragStart) {
          const w = this.selectingRect.x1 - this.selectingRect.x0;
          const h = this.selectingRect.y1 - this.selectingRect.y0;
          if (w > 2 && h > 2) this.callbacks.onSelectRect?.(this.selectingRect);
        }
        this.painting = false;
        this.strokePoints = [];
        this.dragStart = null;
        this.selectingRect = null;
        this.drawOverlay();
      }
    });
  }

  private mmToOverlay(mm: { x: number; y: number }): Vector2 {
    const tex = this.overlay.getSize();
    return new Vector2(
      ((mm.x + this.length / 2) / this.length) * tex.width,
      ((mm.y + this.width / 2) / this.width) * tex.height,
    );
  }

  private rectToOverlay(rect: RectMM) {
    const a = this.mmToOverlay({ x: rect.x0, y: rect.y0 });
    const b = this.mmToOverlay({ x: rect.x1, y: rect.y1 });
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  private clearOverlay(): void {
    const tex = this.overlay.getSize();
    const ctx = this.overlay.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, tex.width, tex.height);
    this.overlay.update();
  }

  private drawOverlay(): void {
    const tex = this.overlay.getSize();
    const ctx = this.overlay.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, tex.width, tex.height);

    // 已确认的活动选区
    if (this.activeRect) {
      const r = this.rectToOverlay(this.activeRect);
      ctx.fillStyle = 'rgba(90,170,255,0.14)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(120,190,255,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
    }
    // 正在拖出的选区
    if (this.selectingRect) {
      const r = this.rectToOverlay(this.selectingRect);
      ctx.fillStyle = 'rgba(255,210,90,0.16)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(255,220,120,0.95)';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    // 笔刷圈 / 进行中的笔触
    if (this.hoverMM && this.mode !== 'orbit' && this.mode !== 'select') {
      const c = this.mmToOverlay(this.hoverMM);
      const radiusPx = (this.brushSizeMm / 2 / this.length) * tex.width;
      if (this.strokePoints.length > 1) {
        ctx.strokeStyle = this.mode === 'carve' ? 'rgba(255,120,90,0.9)' : 'rgba(140,230,255,0.9)';
        ctx.lineWidth = radiusPx * 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        this.strokePoints.forEach((p, idx) => {
          const q = this.mmToOverlay(p);
          if (idx === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, radiusPx, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.overlay.update();
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
