// 极简轨道控制器：左键旋转、右键平移、滚轮缩放（自包含，无 examples 依赖）
import * as THREE from './vendor/three.module.js';

export class OrbitLite {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.minDist = 30;
    this.maxDist = 400;
    this.enabled = true;
    this._sph = new THREE.Spherical();
    this._syncFromCamera();

    this._mode = null;
    this._last = { x: 0, y: 0 };

    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', this._onDown.bind(this));
    window.addEventListener('pointermove', this._onMove.bind(this));
    window.addEventListener('pointerup', this._onUp.bind(this));
    dom.addEventListener('wheel', this._onWheel.bind(this), { passive: false });
  }

  _syncFromCamera() {
    const off = this.camera.position.clone().sub(this.target);
    this._sph.setFromVector3(off);
  }

  _apply() {
    this._sph.radius = THREE.MathUtils.clamp(this._sph.radius, this.minDist, this.maxDist);
    this._sph.phi = THREE.MathUtils.clamp(this._sph.phi, 0.05, Math.PI - 0.05);
    const off = new THREE.Vector3().setFromSpherical(this._sph);
    this.camera.position.copy(this.target).add(off);
    this.camera.lookAt(this.target);
  }

  _onDown(e) {
    if (!this.enabled) return;
    this._mode = e.button === 2 ? 'pan' : 'rotate';
    this._last = { x: e.clientX, y: e.clientY };
  }

  _onMove(e) {
    if (!this.enabled || !this._mode) return;
    const dx = e.clientX - this._last.x;
    const dy = e.clientY - this._last.y;
    this._last = { x: e.clientX, y: e.clientY };
    if (this._mode === 'rotate') {
      this._sph.theta -= dx * 0.008;
      this._sph.phi -= dy * 0.008;
      this._apply();
    } else {
      const panScale = this._sph.radius * 0.0015;
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
      this.target.addScaledVector(right, -dx * panScale);
      this.target.addScaledVector(up, dy * panScale);
      this._apply();
    }
  }

  _onUp() { this._mode = null; }

  _onWheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    this._sph.radius *= 1 + Math.sign(e.deltaY) * 0.1;
    this._apply();
  }
}
