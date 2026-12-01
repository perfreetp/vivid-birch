// three.js 场景管理：地形网格（含等高线/手刷遮罩着色）、树种实例化渲染、
// 笔刷光标与拾取、相机。树用 InstancedMesh（每树种树干+树冠两个实例网格），
// 几千棵树也只有十几次 draw call，转视角流畅。
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const MAX_INSTANCES = 24000;

export class SceneManager {
  constructor(container, hooks) {
    this.container = container;
    this.hooks = hooks; // { getTool, getBrush, onPaint(x,z), onStrokeStart, onStrokeEnd }
    this.spMeshes = new Map();

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x10161d);
    this.scene.fog = new THREE.Fog(0x10161d, 600, 1800);

    this.camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.5, 4000);
    this.camera.position.set(330, 290, 410);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 25, 0);
    this.controls.maxPolarAngle = Math.PI * 0.495;

    const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x37432c, 1.0);
    const dir = new THREE.DirectionalLight(0xfff1d8, 1.6);
    dir.position.set(220, 320, 120);
    this.scene.add(hemi, dir);

    // 共享几何/材质
    this.trunkGeo = new THREE.CylinderGeometry(0.5, 0.75, 1, 5);
    this.trunkGeo.translate(0, 0.5, 0);
    this.coneGeo = new THREE.ConeGeometry(1, 1, 7);
    this.coneGeo.translate(0, 0.5, 0);
    this.blobGeo = new THREE.IcosahedronGeometry(0.8, 1);
    this.blobGeo.translate(0, 0.55, 0);
    this.trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });

    // 笔刷光标
    this.cursor = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.93, 1, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.cursorRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x4dff88, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
    const discGeo = new THREE.CircleGeometry(1, 48);
    discGeo.rotateX(-Math.PI / 2);
    this.cursorDisc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0x4dff88, transparent: true, opacity: 0.12, depthTest: false, side: THREE.DoubleSide }));
    this.cursor.add(this.cursorRing, this.cursorDisc);
    this.cursor.visible = false;
    this.cursor.renderOrder = 10;
    this.scene.add(this.cursor);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.painting = false;

    this._onPointerMove = this.onPointerMove.bind(this);
    this._onPointerDown = this.onPointerDown.bind(this);
    this._onPointerUp = this.onPointerUp.bind(this);
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);

    this._resizeObs = new ResizeObserver(() => {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this._resizeObs.observe(container);

    this._disposed = false;
    const loop = () => {
      if (this._disposed) return;
      requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  // ---------- 地形 ----------
  buildTerrain(terrain, mask) {
    this.terrain = terrain;
    this.mask = mask;
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh.material.dispose();
    }
    const { size, world, heights } = terrain;
    const geo = new THREE.PlaneGeometry(world, world, size - 1, size - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const i = k % size, j = Math.floor(k / size);
      pos.setY(k, heights[j * size + i]);
    }
    geo.computeVertexNormals();

    // 遮罩纹理
    const res = mask.res;
    this.maskData = new Uint8Array(res * res * 4);
    this.maskTex = new THREE.DataTexture(this.maskData, res, res, THREE.RGBAFormat);
    this.maskTex.magFilter = THREE.LinearFilter;
    this.maskTex.minFilter = THREE.LinearFilter;
    this.maskTex.flipY = true; // PlaneGeometry 的 v 方向与遮罩行序相反
    this.maskTex.needsUpdate = true;
    this.updateMaskTexture();

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    const self = this;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMask = { value: self.maskTex };
      shader.uniforms.uContour = { value: 1 };
      shader.uniforms.uShowMask = { value: 1 };
      shader.uniforms.uInterval = { value: 8 };
      shader.uniforms.uMinH = { value: terrain.minH };
      shader.uniforms.uMaxH = { value: terrain.maxH };
      self.terrainShader = shader;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vElev;\nvarying vec2 vMaskUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvElev = position.y;\nvMaskUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vElev;
varying vec2 vMaskUv;
uniform sampler2D uMask;
uniform float uContour;
uniform float uShowMask;
uniform float uInterval;
uniform float uMinH;
uniform float uMaxH;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  // 高程色带：谷底绿 → 坡面褐 → 高处灰岩
  float t = clamp((vElev - uMinH) / max(1e-5, uMaxH - uMinH), 0.0, 1.0);
  vec3 cLow = vec3(0.16, 0.30, 0.13);
  vec3 cMid = vec3(0.30, 0.28, 0.17);
  vec3 cHigh = vec3(0.42, 0.41, 0.40);
  vec3 terr = mix(mix(cLow, cMid, smoothstep(0.0, 0.45, t)), cHigh, smoothstep(0.45, 1.0, t));
  diffuseColor.rgb = terr;

  // 等高线：细线每 uInterval 一条，每 5 条一根加粗主线
  if (uContour > 0.5) {
    float g = vElev / uInterval;
    float d = abs(fract(g + 0.5) - 0.5);
    float w = fwidth(g) * 1.4 + 1e-4;
    float line = 1.0 - smoothstep(0.0, w, d);
    float g5 = g / 5.0;
    float d5 = abs(fract(g5 + 0.5) - 0.5);
    float w5 = fwidth(g5) * 1.6 + 1e-4;
    float line5 = 1.0 - smoothstep(0.0, w5, d5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.11, 0.09), line * 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.07, 0.06), line5 * 0.5);
  }

  // 手刷遮罩：密林绿 / 疏林橙，alpha 即笔刷强度（边缘自然过渡）
  vec4 mk = texture2D(uMask, vMaskUv);
  if (uShowMask > 0.5 && mk.r > 0.003) {
    float dv = clamp(mk.g * 2.0, 0.0, 1.0);
    vec3 tint = mix(vec3(0.95, 0.45, 0.10), vec3(0.15, 0.85, 0.35), dv);
    diffuseColor.rgb = mix(diffuseColor.rgb, tint, mk.r * 0.5);
  }
}`);
    };

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.terrainMesh);
  }

  updateMaskTexture() {
    if (!this.maskTex) return;
    this.mask.fillTexture(this.maskData);
    this.maskTex.needsUpdate = true;
  }

  setContours(on) { if (this.terrainShader) this.terrainShader.uniforms.uContour.value = on ? 1 : 0; }
  setMaskOverlay(on) { if (this.terrainShader) this.terrainShader.uniforms.uShowMask.value = on ? 1 : 0; }

  // ---------- 植被实例 ----------
  updateTrees(trees, speciesList) {
    const byId = new Map();
    for (const sp of speciesList) byId.set(sp.id, { sp, list: [] });
    for (const t of trees) {
      const e = byId.get(t.sp);
      if (e) e.list.push(t);
    }
    // 清理已删除树种的网格
    for (const [id, meshes] of this.spMeshes) {
      if (!byId.has(id)) {
        this.scene.remove(meshes.trunk, meshes.canopy);
        meshes.canopy.material.dispose();
        this.spMeshes.delete(id);
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    for (const [id, { sp, list }] of byId) {
      let meshes = this.spMeshes.get(id);
      if (meshes && meshes.shape !== sp.shape) {
        // 形态变了（针叶↔阔叶），重建树冠网格
        this.scene.remove(meshes.trunk, meshes.canopy);
        meshes.canopy.material.dispose();
        meshes = null;
        this.spMeshes.delete(id);
      }
      if (!meshes) {
        const canopyMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(sp.color) });
        const trunk = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, MAX_INSTANCES);
        const canopy = new THREE.InstancedMesh(sp.shape === 'cone' ? this.coneGeo : this.blobGeo, canopyMat, MAX_INSTANCES);
        trunk.frustumCulled = false;
        canopy.frustumCulled = false;
        this.scene.add(trunk, canopy);
        meshes = { trunk, canopy, shape: sp.shape };
        this.spMeshes.set(id, meshes);
      } else {
        meshes.canopy.material.color.set(sp.color);
      }
      const n = Math.min(list.length, MAX_INSTANCES);
      for (let k = 0; k < n; k++) {
        const t = list[k];
        q.setFromAxisAngle(up, t.rot);
        // 树干：高 0.5h
        pos.set(t.x, t.y - 0.2, t.z);
        scl.set(t.h * 0.05, t.h * 0.5, t.h * 0.05);
        m.compose(pos, q, scl);
        meshes.trunk.setMatrixAt(k, m);
        // 树冠
        if (sp.shape === 'cone') {
          pos.set(t.x, t.y + t.h * 0.32, t.z);
          scl.set(t.h * 0.24, t.h * 0.68, t.h * 0.24);
        } else {
          pos.set(t.x, t.y + t.h * 0.42, t.z);
          scl.set(t.h * 0.34, t.h * 0.42, t.h * 0.34);
        }
        m.compose(pos, q, scl);
        meshes.canopy.setMatrixAt(k, m);
      }
      meshes.trunk.count = n;
      meshes.canopy.count = n;
      meshes.trunk.instanceMatrix.needsUpdate = true;
      meshes.canopy.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------- 交互 ----------
  setTool(tool) {
    this.controls.mouseButtons.LEFT = tool === 'brush' ? null : THREE.MOUSE.ROTATE;
    if (tool !== 'brush') this.cursor.visible = false;
  }

  pickTerrain(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.terrainMesh, false)[0];
    return hit ? hit.point : null;
  }

  onPointerMove(e) {
    if (this.hooks.getTool() !== 'brush' || !this.terrainMesh) return;
    const p = this.pickTerrain(e);
    if (!p) { this.cursor.visible = false; return; }
    const brush = this.hooks.getBrush();
    this.cursor.visible = true;
    this.cursor.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.5, p.z);
    this.cursor.scale.setScalar(brush.radius);
    const color = brush.mode === 'dense' ? 0x4dff88 : brush.mode === 'sparse' ? 0xffa040 : 0xff5050;
    this.cursorRing.material.color.set(color);
    this.cursorDisc.material.color.set(color);
    if (this.painting) this.hooks.onPaint(p.x, p.z);
  }

  onPointerDown(e) {
    if (this.hooks.getTool() !== 'brush' || e.button !== 0) return;
    const p = this.pickTerrain(e);
    if (!p) return;
    this.painting = true;
    this.controls.enabled = false;
    this.hooks.onStrokeStart();
    this.hooks.onPaint(p.x, p.z);
  }

  onPointerUp() {
    if (!this.painting) return;
    this.painting = false;
    this.controls.enabled = true;
    this.hooks.onStrokeEnd();
  }

  // ---------- 镜头 ----------
  getCamera() {
    return {
      pos: this.camera.position.toArray().map(v => +v.toFixed(2)),
      target: this.controls.target.toArray().map(v => +v.toFixed(2)),
    };
  }

  setCamera(shot) {
    this.camera.position.fromArray(shot.pos);
    this.controls.target.fromArray(shot.target);
    this.controls.update();
  }

  dispose() {
    this._disposed = true;
    this._resizeObs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.renderer.dispose();
    el.remove();
  }
}
