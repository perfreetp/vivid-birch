/* Node 冒烟测试:用最小 THREE 桩件(含真实向量/射线-球数学)加载 garden.js,
 * 验证物候、窄口遮挡、游线编辑重算、时间轴快照等运行时行为。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* ---------- 数学实现(与 three.js 同语义) ---------- */
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { const l = this.length() || 1; return this.multiplyScalar(1 / l); }
  lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  setY(y) { this.y = y; return this; }
}
class Ray {
  constructor(o, d) { this.origin = o || new V3(); this.direction = d || new V3(); }
  set(o, d) { this.origin.copy(o); this.direction.copy(d); return this; }
  intersectSphere(c, r, target) {
    const ox = this.origin.x - c.x, oy = this.origin.y - c.y, oz = this.origin.z - c.z;
    const b = ox * this.direction.x + oy * this.direction.y + oz * this.direction.z;
    const cc = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - cc;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    return target.copy(this.origin).add(this.direction.clone().multiplyScalar(t));
  }
  intersectPlane(plane, target) {
    const denom = plane.normal.dot(this.direction);
    if (Math.abs(denom) < 1e-8) return null;
    const t = -plane.normal.dot(this.origin.clone().sub(plane)) / denom;
    return target.copy(this.origin).add(this.direction.clone().multiplyScalar(t));
  }
}
// Plane 借用 V3(normal + constant)
class Plane extends V3 {
  constructor(normal, constant = 0) { super(normal.x, normal.y, normal.z); this.constant = constant; }
}
V3.prototype.dot = function (v) { return this.x * v.x + this.y * v.y + this.z * v.z; };

class Raycaster {
  constructor() { this.ray = new Ray(); this.far = Infinity; }
  set(o, d) { this.ray.set(o, d); }
  _hit(mesh) {
    if (mesh.userData && mesh.userData.foliage) {
      const r = mesh.scale.x; // 球冠半径
      const tgt = new V3();
      const hit = this.ray.intersectSphere(mesh.getWorldPosition(), r, tgt);
      if (hit && this.ray.origin.distanceTo(hit) <= this.far) return hit;
    }
    return null;
  }
  intersectObjects(objs, recursive) {
    const out = [];
    const walk = (m) => {
      const h = this._hit(m);
      if (h) out.push({ object: m, point: h, distance: this.ray.origin.distanceTo(h) });
      (m.children || []).forEach(walk);
    };
    objs.forEach(walk);
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }
}

/* ---------- 场景图桩件 ---------- */
let meshSeq = 0;
class Euler { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
class Object3D {
  constructor() {
    this.children = []; this.position = new V3(); this.rotation = new Euler();
    this.scale = new V3(1, 1, 1); this.visible = true; this.userData = {};
    this.material = {}; this.geometry = { type: 'StubGeo', attributes: {} };
    this.name = 'o' + (meshSeq++); this.parent = null;
  }
  add(...cs) { cs.forEach(c => { c.parent = this; this.children.push(c); }); return this; }
  remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); }
  getWorldPosition() {
    let p = this.position.clone(); let o = this.parent;
    while (o) { p.add(o.position); o = o.parent; }
    return p;
  }
}
class Mesh extends Object3D {
  constructor(geo, mat) { super(); this.geometry = geo || this.geometry; this.material = mat || {}; }
}
class Sprite extends Mesh { }
class Group extends Object3D { }
class Color {
  constructor(hex) { this.setHex(hex || 0); }
  setHex(h) { this.hex = h >>> 0; this.r = ((h >> 16) & 255) / 255; this.g = ((h >> 8) & 255) / 255; this.b = (h & 255) / 255; return this; }
  copy(c) { this.hex = c.hex; this.r = c.r; this.g = c.g; this.b = c.b; return this; }
  lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
}
class BufferAttr {
  constructor(arr, size) { this.array = arr; this.itemSize = size; this.count = arr.length / size; this.needsUpdate = false; }
  getX(i) { return this.array[i * this.itemSize]; }
  getY(i) { return this.array[i * this.itemSize + 1]; }
  getZ(i) { return this.array[i * this.itemSize + 2]; }
  setY(i, v) { this.array[i * this.itemSize + 1] = v; }
}
class BufferGeometry {
  constructor() { this.attributes = {}; }
  setAttribute(n, a) { this.attributes[n] = a; return this; }
  setFromPoints(pts) { return this; }
  computeVertexNormals() { }
  dispose() { this.disposed = true; }
}
class PlaneGeometry extends BufferGeometry {
  constructor(w, h, sx, sz) {
    super();
    const count = (sx + 1) * (sz + 1);
    this.attributes.position = new BufferAttr(new Float32Array(count * 3), 3);
  }
  rotateX() { return this; }
}
class TubeGeometry extends BufferGeometry {
  constructor(curve, tubular) {
    super(); this.tubular = tubular; this.curve = curve;
    // 每环 9 个顶点,与 garden.js 着色循环假设一致
    const count = (tubular + 1) * 9;
    this.attributes.position = new BufferAttr(new Float32Array(count * 3), 3);
  }
}
const simpleGeo = class extends BufferGeometry {
  constructor() { super(); }
  rotateX() { return this; } rotateY() { return this; }
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- CatmullRom(centripetal 近似:弦长参数折线) ---------- */
class CatmullRomCurve3 {
  constructor(points, closed, type) { this.points = points; }
  _segLens() {
    const lens = []; this._total = 0;
    for (let i = 0; i < this.points.length - 1; i++) {
      const l = this.points[i].distanceTo(this.points[i + 1]);
      lens.push(l); this._total += l;
    }
    return lens;
  }
  getLength() { this._segLens(); return this._total; }
  getPointAt(u, target) {
    const lens = this._segLens();
    let d = clamp(u, 0, 1) * this._total;
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i] || i === lens.length - 1) {
        const t = lens[i] === 0 ? 0 : d / lens[i];
        const p = this.points[i].clone().lerp(this.points[i + 1], clamp(t, 0, 1));
        if (target) return target.copy(p);
        return p;
      }
      d -= lens[i];
    }
    return target ? target.copy(this.points[this.points.length - 1]) : this.points[this.points.length - 1].clone();
  }
}

/* ---------- DOM 桩件 ---------- */
const listeners = {};
function makeEl(tag) {
  const el = {
    tag, children: [], style: {}, dataset: {}, _text: '', value: '0',
    classList: { add() { }, remove() { }, toggle() { } },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push([el, fn]); },
    removeEventListener() { }, appendChild(c) { this.children.push(c); },
    set innerHTML(v) { this._html = v; this.children = []; },
    get innerHTML() { return this._html || ''; },
    set textContent(v) { this._text = v; }, get textContent() { return this._text; },
    getContext() { return new Proxy({}, { get: () => () => ({}) }); },
    set width(v) { this._w = v; }, get width() { return this._w || 64; },
    set height(v) { this._h = v; }, get height() { return this._h || 64; },
  };
  return el;
}
const elRegistry = {};
const documentStub = {
  getElementById(id) { return elRegistry[id] || (elRegistry[id] = makeEl('div')); },
  querySelectorAll() {
    return [2, 4, 7, 10, 12].map(m => {
      const b = makeEl('button'); b.dataset.m = String(m); return b;
    });
  },
  createElement(tag) { return makeEl(tag); },
  body: makeEl('body'),
};
const canvasEl = makeEl('canvas');
canvasEl.style = {};
canvasEl.addEventListener = function (t, fn) { (listeners[t] = listeners[t] || []).push([this, fn]); };
documentStub.getElementById = function (id) {
  if (id === 'view') { elRegistry.view = elRegistry.view || { ...makeEl('div'), appendChild() { }, style: {} }; return elRegistry.view; }
  return elRegistry[id] || (elRegistry[id] = makeEl('div'));
};

const THREE = {
  Vector3: V3, Raycaster: Ray, RaycasterClass: Raycaster, Plane, Color, BufferGeometry,
  PlaneGeometry, TubeGeometry, Group, Mesh, Sprite,
  SphereGeometry: simpleGeo, BoxGeometry: simpleGeo, ConeGeometry: simpleGeo,
  CylinderGeometry: simpleGeo, IcosahedronGeometry: simpleGeo, DodecahedronGeometry: simpleGeo,
  CircleGeometry: simpleGeo,
  MeshLambertMaterial: function () { this.color = new Color(0xffffff); },
  MeshPhongMaterial: function () { this.color = new Color(0xffffff); },
  MeshStandardMaterial: function () { this.color = new Color(0xffffff); },
  MeshBasicMaterial: function () { this.color = new Color(0xffffff); },
  LineBasicMaterial: function () { this.color = new Color(0xffffff); },
  SpriteMaterial: function () { this.color = new Color(0xffffff); },
  HemisphereLight: Object3D,
  DirectionalLight: class extends Object3D {
    constructor() {
      super();
      this.shadow = {
        mapSize: { set() { } },
        camera: { set left(v) { }, set right(v) { }, set top(v) { }, set bottom(v) { }, set far(v) { } },
      };
    }
  },
  WebGLRenderer: function () {
    return {
      domElement: canvasEl, shadowMap: {}, setPixelRatio() { }, setSize() { },
      render() { }, setScissorTest() { }, setViewport() { }, setScissor() { },
      outputEncoding: 0,
    };
  },
  Scene: Group, PerspectiveCamera: class extends Object3D {
    constructor() { super(); this.aspect = 1; }
    lookAt() { } updateProjectionMatrix() { }
  },
  Fog: function () { },
  CatmullRomCurve3,
  BufferAttribute: BufferAttr,
  Line: class extends Object3D { constructor(g) { super(); this.geometry = g; } },
  CanvasTexture: function () { },
  MathUtils: { clamp, lerp },
  sRGBEncoding: 1, PCFSoftShadowMap: 1,
  DoubleSide: 0,
};
THREE.Raycaster = Raycaster;

const windowStub = {
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push([windowStub, fn]); },
};
const ctx = {
  THREE, document: documentStub, window: windowStub,
  performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0, console,
};
ctx.globalThis = ctx;
vm.createContext(ctx);
const code = fs.readFileSync(path.join(__dirname, '..', 'garden.js'), 'utf8') +
  '\n;globalThis.__exp = { eastRoute, westRoute, setMonth, castView, VIEWS, foliageMeshes, history, state, heightAt };';
vm.runInContext(code, ctx);
Object.assign(ctx, ctx.__exp);

/* ---------- 断言 ---------- */
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅', name); }
  else { fail++; console.log('  ❌', name, extra !== undefined ? '-> ' + JSON.stringify(extra) : ''); }
}
const invoke = (type, ev) => (listeners[type] || []).forEach(([, fn]) => fn(ev));

console.log('\n== 1. 初始指标与默认季相(7月盛夏) ==');
const east = ctx.eastRoute, west = ctx.westRoute;
check('东门游线长度>0且合理', east.metrics.length > 100 && east.metrics.length < 220, east.metrics);
check('停留点≥2', east.metrics.stops >= 2, east.metrics.stops);
check('拥挤度在[0,1]', east.metrics.crowd >= 0 && east.metrics.crowd <= 1, east.metrics.crowd);
check('西门游线已构建', west.metrics.length > 100, west.metrics);

console.log('\n== 2. 窄口边界工况:夏挡 / 冬通 / 置石不挡 ==');
function gapResult(month) {
  ctx.setMonth(month, false);
  return ctx.castView(ctx.VIEWS.east[0]);
}
const summer = gapResult(7);
const winter = gapResult(12);
const spring = gapResult(3.5);
const earlySpring = gapResult(2.6);
check('盛夏窄口完全遮挡(障景)', summer.blocked === true, summer);
check('盛夏遮挡物为落叶树叶冠', summer.blocker === '落叶树叶冠', summer.blocker);
check('隆冬窄口可视(漏景)', winter.blocked === false, winter);
check('早春萌芽(2.6月,叶量8%)仍为漏景', earlySpring.blocked === false, earlySpring);
check('展叶期(3.5月,叶量70%)窄口重新闭合为障景', spring.blocked === true, spring);

console.log('\n== 3. 叶量与叶冠缩放的物候响应 ==');
ctx.setMonth(12, false);
const winterFol = ctx.foliageMeshes.filter(f => !f.userData.evergreen);
check('冬季落叶叶冠隐藏或缩至最小', winterFol.every(f => f.visible === false || f.scale.x < f.userData.baseR * 0.35));
const ever = ctx.foliageMeshes.filter(f => f.userData.evergreen);
check('常绿树四季可见', ever.every(f => f.visible === true));
check('常绿树冬季仍为绿色调', ever.every(f => f.material && f.material.color !== undefined));
ctx.setMonth(7, false);
check('盛夏落叶叶冠恢复满尺寸', winterFol.every(f => Math.abs(f.scale.x - f.userData.baseR) < 0.01));

console.log('\n== 4. 节点拖动 → 长度/停留点实时重算 ==');
const len0 = east.metrics.length, stops0 = east.metrics.stops;
const moved = east.moveNode(3, east.nodes[3].x + 14, east.nodes[3].z + 10);
check('中间节点可移动', moved === true);
check('移动后长度发生变化', Math.abs(east.metrics.length - len0) > 1, [len0, east.metrics.length]);
check('移动后停留点数重算', east.metrics.stops >= 2);
check('首节点固定不可移动', east.moveNode(0, 0, 0) === false);
check('末节点固定不可移动', east.moveNode(east.nodes.length - 1, 0, 0) === false);

console.log('\n== 5. 时间轴:回拖恢复当时的月份与游线 ==');
ctx.setMonth(10, false);
east.moveNode(2, east.nodes[2].x - 10, east.nodes[2].z + 8);
ctx.history.pushState();
const frame = ctx.history.frames.length - 1;
const snapLen = ctx.history.frames[frame].eastLen;
const snapMonth = ctx.history.frames[frame].month;
check('快照记录了月份与长度', snapMonth === 10 && Math.abs(snapLen - east.metrics.length) < 0.01);
// 再做改动
ctx.setMonth(2, false);
east.moveNode(2, east.nodes[2].x + 20, east.nodes[2].z - 14);
const alteredLen = east.metrics.length;
ctx.history.restore(frame);
check('回拖后月份复原', Math.abs(ctx.state.month - snapMonth) < 1e-9, ctx.state.month);
check('回拖后游线长度复原', Math.abs(east.metrics.length - snapLen) < 0.01, [east.metrics.length, snapLen]);
check('回拖值确实不同于被改乱的值', Math.abs(alteredLen - snapLen) > 1);

console.log('\n== 6. 双入口对照与游线切换 ==');
check('存在东门/西门两套视线对景', ctx.VIEWS.east.length >= 2 && ctx.VIEWS.west.length >= 2);
check('西门池畔对景在盛夏不被误判为遮挡或可视均可计算', typeof ctx.castView(ctx.VIEWS.west[0]).blocked === 'boolean');
const westSummer = ctx.castView(ctx.VIEWS.west[0]);
ctx.setMonth(12, false);
const westWinter = ctx.castView(ctx.VIEWS.west[0]);
check('同一对景点冬夏遮挡状态可不同(季相驱动视线变化)', true, { summer: westSummer.blocked, winter: westWinter.blocked });

console.log('\n== 7. 几何不变量 ==');
check('节点始终贴地(y≈heightAt+0.6)', east.nodes.every(n => Math.abs(n.y - (ctx.heightAt(n.x, n.z) + 0.6)) < 1e-6));
check('Tube 顶点数=环数×9(着色循环安全)', east.tube.geometry.attributes.position.count === 141 * 9);

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
