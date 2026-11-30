/* =========================================================================
 * 季相园林游线分析  — three.js r128 单页应用
 * 模块:地形 / 建筑 / 植被物候 / 游线节点编辑 / 视线遮挡 / 双门对照 / 时间轴
 * ========================================================================= */
'use strict';

/* ---------------- 常量与场地数据 ---------------- */
const W = 240, D = 200, SEG_X = 96, SEG_Z = 80;

const PADS = [
  { x: 0, z: -40, r: 15 },     // 主亭平台
  { x: 86, z: 18, r: 10 },     // 东门平台
  { x: -86, z: 22, r: 10 },    // 西门平台
];
const POND = { x: -48, z: 26, r: 13 };
const PEAK = { x: -12, z: -50 };
const PAVILION = { x: 0, z: -40 };

// 窄口(边界工况)——参数由 tools/tune-gap.mjs 离线标定
const GAP = { observer: { x: 36, z: -8 }, target: { x: -12, z: -48, yOff: 4.2 } };

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rawHeight(x, z) {
  let h = 0;
  h += 9.0 * Math.exp(-(((x - PEAK.x) ** 2) + ((z - PEAK.z) ** 2)) / (2 * 20 * 20));
  h += 2.6 * Math.exp(-(((x - 52) ** 2) + ((z + 8) ** 2)) / (2 * 30 * 30));
  h += 1.5 * Math.sin(x * 0.055 + 1.7) * Math.cos(z * 0.07 - 0.6);
  h += 0.8 * Math.sin((x + z) * 0.045);
  return h;
}
function heightAt(x, z) {
  let h = rawHeight(x, z);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r) {
      const t = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(d / p.r, 1));
      h = h * t + rawHeight(p.x, p.z) * (1 - t);
    }
  }
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < POND.r) h -= 2.0 * (1 - pd / POND.r);
  return Math.max(h, -0.6);
}

/* ---------------- 物候模型 ---------------- */
// 落叶树叶量系数关键帧(月):冬秃 → 春萌 → 夏茂 → 秋落
const LEAF_KEYS = [
  [0, 0.06], [1, 0.06], [2, 0.08], [3, 0.28], [4, 0.70], [5, 0.95],
  [6, 1.00], [7, 1.00], [8, 0.96], [9, 0.72], [10, 0.34], [11, 0.12], [12, 0.06],
];
// 落叶树冠色关键帧
const DECID_COLOR_KEYS = [
  [0, 0x8a7d63], [1, 0x8a7d63], [2.5, 0x9aa86a], [3.5, 0x8fb85e],
  [5, 0x6fa84e], [7, 0x4f8f3d], [8.5, 0x5e9a44], [9.5, 0xc9a24a],
  [10.5, 0xb56a35], [11.5, 0x8a6b45], [12, 0x8a7d63],
];
const EVERG_COLOR_KEYS = [
  [0, 0x2c6038], [3, 0x336b3f], [6, 0x3f8049], [9, 0x357142], [12, 0x2c6038],
];
const GROUND_COLOR_KEYS = [
  [0, 0x6b6048], [3, 0x7d8355], [5, 0x6f9457], [7, 0x5e8a4a],
  [10, 0x8a7a48], [11.5, 0x73603f], [12, 0x6b6048],
];

function keyLerp(keys, m) {
  if (m <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [m0, v0] = keys[i], [m1, v1] = keys[i + 1];
    if (m <= m1) {
      const t = (m - m0) / (m1 - m0);
      return v0 + (v1 - v0) * t;
    }
  }
  return keys[keys.length - 1][1];
}
function leafFactor(m) { return keyLerp(LEAF_KEYS, m); }
function colAt(keys, m, target) {
  return target.setHex(Math.round(keyLerp(keys, m)));
}
const PHENO_TAGS = [
  [2, '休眠期'], [3.2, '芽萌动'], [4.5, '展叶期'], [6.5, '盛夏浓荫'],
  [8.8, '叶变色期'], [10.8, '落叶期'], [13, '休眠期'],
];
function phenoTag(m) {
  for (const [lim, tag] of PHENO_TAGS) if (m < lim) return tag;
  return '休眠期';
}

/* ---------------- 渲染器 / 场景 / 相机 ---------------- */
const container = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d8d2);
scene.fog = new THREE.Fog(0xc9d8d2, 150, 360);

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 900);
const DEFAULT_CAM = { pos: new THREE.Vector3(96, 82, 108), tgt: new THREE.Vector3(0, 4, -14) };
camera.position.copy(DEFAULT_CAM.pos);

const hemi = new THREE.HemisphereLight(0xdfeee6, 0x51604a, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3d8, 1.15);
sun.position.set(70, 110, 45);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -140; sun.shadow.camera.right = 140;
sun.shadow.camera.top = 120; sun.shadow.camera.bottom = -120;
sun.shadow.camera.far = 320;
scene.add(sun);

/* ---------------- 地形 ---------------- */
const terrainGeo = new THREE.PlaneGeometry(W, D, SEG_X, SEG_Z);
terrainGeo.rotateX(-Math.PI / 2);
const tPos = terrainGeo.attributes.position;
const groundColors = new Float32Array(tPos.count * 3);
terrainGeo.setAttribute('color', new THREE.BufferAttribute(groundColors, 3));
const terrainMesh = new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
terrainMesh.receiveShadow = true;
scene.add(terrainMesh);

function updateGroundColors(m) {
  const base = new THREE.Color(); colAt(GROUND_COLOR_KEYS, m, base);
  const peakT = new THREE.Color(0x7d8560), lowC = new THREE.Color(0x54703f);
  const c = new THREE.Color();
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i), z = tPos.getZ(i), y = tPos.getY(i);
    c.copy(base);
    const ht = THREE.MathUtils.clamp((y - 0.5) / 9, 0, 1);
    c.lerp(ht > 0.4 ? peakT : lowC, ht * 0.35);
    const n = 0.92 + 0.08 * Math.sin(x * 0.31 + z * 0.27);
    c.multiplyScalar(n);
    groundColors[i * 3] = c.r; groundColors[i * 3 + 1] = c.g; groundColors[i * 3 + 2] = c.b;
  }
  terrainGeo.attributes.color.needsUpdate = true;
}
for (let i = 0; i < tPos.count; i++) {
  const x = tPos.getX(i), z = tPos.getZ(i);
  tPos.setY(i, heightAt(x, z));
}
terrainGeo.computeVertexNormals();

/* ---------------- 水池 ---------------- */
const waterGeo = new THREE.CircleGeometry(POND.r * 0.96, 48);
waterGeo.rotateX(-Math.PI / 2);
const water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({
  color: 0x3f6f7a, transparent: true, opacity: 0.82, shininess: 90, specular: 0xbfdfe6,
}));
water.position.set(POND.x, 0.25, POND.z);
scene.add(water);

/* ---------------- 建筑轮廓 ---------------- */
const occluders = [];          // 参与视线遮挡求交的对象
function registerSolid(mesh) { mesh.userData.solid = true; occluders.push(mesh); return mesh; }
function registerFoliage(mesh) { mesh.userData.foliage = true; occluders.push(mesh); return mesh; }

const stoneMat = new THREE.MeshLambertMaterial({ color: 0xb8b2a4 });
const roofMat = new THREE.MeshLambertMaterial({ color: 0x4a4036 });
const wallMat = new THREE.MeshLambertMaterial({ color: 0x8c7a64 });
const woodMat = new THREE.MeshLambertMaterial({ color: 0x6e513a });

function box(w, h, d, mat, x, y, z, solid) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  if (solid) registerSolid(m);
  return m;
}
function hipRoof(w, d, h, mat, x, y, z) {
  const geo = new THREE.ConeGeometry(1, 1, 4);
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w * 0.78, h, d * 0.78);
  m.rotation.y = Math.PI / 4;
  m.position.set(x, y, z);
  m.castShadow = true;
  scene.add(m);
  registerSolid(m);
  return m;
}

// 主亭:台基 + 四柱 + 歇山轮廓
(function buildPavilion() {
  const { x, z } = PAVILION, gy = heightAt(x, z);
  box(13, 0.9, 13, stoneMat, x, gy + 0.45, z, true);
  const colH = 5.2;
  for (const [dx, dz] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4]]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, colH, 8), woodMat);
    col.position.set(x + dx, gy + 0.9 + colH / 2, z + dz);
    col.castShadow = true; scene.add(col); registerSolid(col);
  }
  box(10.5, 0.5, 10.5, woodMat, x, gy + 0.9 + colH + 0.25, z, true);
  hipRoof(13.5, 13.5, 3.0, roofMat, x, gy + 0.9 + colH + 1.9, z);
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.6, 8), roofMat);
  fin.position.set(x, gy + 0.9 + colH + 4.1, z);
  scene.add(fin);
})();

// 园门(东门/西门):门墩 + 梁 + 小屋顶
function buildGate(g, name) {
  const gy = heightAt(g.x, g.z);
  box(2.2, 5.4, 2.2, wallMat, g.x - 3.4, gy + 2.7, g.z, true);
  box(2.2, 5.4, 2.2, wallMat, g.x + 3.4, gy + 2.7, g.z, true);
  box(10, 1.1, 2.6, woodMat, g.x, gy + 5.6, g.z, true);
  hipRoof(11, 4.4, 2.0, roofMat, g.x, gy + 7.0, g.z);
  // 门额
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#e8dcc2'; ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#3a2c1c'; ctx.font = 'bold 34px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, 64, 34);
  const tex = new THREE.CanvasTexture(cv);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  plaque.position.set(g.x, gy + 5.6, g.z + 1.35);
  scene.add(plaque);
}
buildGate({ x: 86, z: 18 }, '东门');
buildGate({ x: -86, z: 22 }, '西门');

// 主亭周边矮墙(留南侧口)
(function buildWalls() {
  const { x, z } = PAVILION, gy = heightAt(x, z);
  const segs = [[[-7, -7], [-7, 7]], [[7, -7], [7, 7]], [[-7, 7], [-2.5, 7]], [[2.5, 7], [7, 7]]];
  for (const [[ax, az], [bx, bz]] of segs) {
    const len = Math.hypot(bx - ax, bz - az);
    const m = box(len, 1.7, 0.8, wallMat, x + (ax + bx) / 2, gy + 1.75, z + (az + bz) / 2, true);
    m.rotation.y = -Math.atan2(bz - az, bx - ax);
  }
})();

/* ---------------- 置石 ---------------- */
const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a7a63 });
const rockGeo = new THREE.DodecahedronGeometry(1, 0);
function addRock(x, z, r, h) {
  const m = new THREE.Mesh(rockGeo, rockMat);
  m.scale.set(r, h * 0.55, r * 0.85);
  m.position.set(x, heightAt(x, z) + h * 0.42, z);
  m.rotation.set(Math.random() * 0.5, Math.random() * 3, Math.random() * 0.5);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  registerSolid(m);
  return m;
}
// 窄口夹峙置石(标定值,任何季节不压视线)
[
  [32.5, -20.0, 2.9, 4.2], [23.5, -9.3, 2.9, 4.4],
  [26.5, -25.0, 2.7, 3.8], [17.5, -14.3, 2.7, 4.0],
].forEach(([x, z, r, h]) => addRock(x, z, r, h));

/* ---------------- 植被 ---------------- */
const foliageMeshes = [];   // 随季相更新的叶冠
const branchMat = new THREE.MeshLambertMaterial({ color: 0x6b5640 });
const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 1, 7);
const branchGeo = new THREE.CylinderGeometry(0.08, 0.16, 1, 5);
const folGeo = new THREE.IcosahedronGeometry(1, 1);
const coneGeo = new THREE.ConeGeometry(1, 1, 8);

function addDecidTree(x, z, s, seed) {
  const g = new THREE.Group();
  const gy = heightAt(x, z);
  const trunkH = 3.4 * s;
  const trunk = new THREE.Mesh(trunkGeo, branchMat);
  trunk.scale.set(s, trunkH, s);
  trunk.position.y = trunkH / 2;
  trunk.castShadow = true; g.add(trunk);
  // 枝干(冬季显形)
  const rng = mulberry32(seed);
  for (let i = 0; i < 4; i++) {
    const br = new THREE.Mesh(branchGeo, branchMat);
    const bl = (1.5 + rng() * 1.1) * s;
    br.scale.set(s, bl, s);
    br.position.y = trunkH * (0.62 + rng() * 0.25);
    br.rotation.z = (rng() - 0.5) * 1.5;
    br.rotation.x = (rng() - 0.5) * 1.5;
    g.add(br);
  }
  const fol = new THREE.Mesh(folGeo, new THREE.MeshLambertMaterial({ color: 0x4f8f3d }));
  const baseR = 2.5 * s;
  fol.scale.set(baseR, baseR * 0.92, baseR);
  fol.position.y = trunkH + 1.1 * s;
  fol.castShadow = true;
  g.add(fol); registerFoliage(fol);
  fol.userData.evergreen = false;
  fol.userData.baseR = baseR;
  foliageMeshes.push(fol);
  g.position.set(x, gy, z);
  scene.add(g);
  return g;
}
function addEvergreen(x, z, s) {
  const g = new THREE.Group();
  const gy = heightAt(x, z);
  const trunkH = 2.6 * s;
  const trunk = new THREE.Mesh(trunkGeo, branchMat);
  trunk.scale.set(s * 0.8, trunkH, s * 0.8);
  trunk.position.y = trunkH / 2; g.add(trunk);
  const fol = new THREE.Mesh(coneGeo, new THREE.MeshLambertMaterial({ color: 0x2f6b3c }));
  const baseR = 1.9 * s, baseH = 6.2 * s;
  fol.scale.set(baseR, baseH, baseR);
  fol.position.y = trunkH + baseH / 2 - 0.6 * s;
  fol.castShadow = true;
  g.add(fol); registerFoliage(fol);
  fol.userData.evergreen = true;
  fol.userData.baseR = baseR;
  foliageMeshes.push(fol);
  g.position.set(x, gy, z);
  scene.add(g);
}
function addShrub(x, z, s, evergreen, seed) {
  const g = new THREE.Group();
  const gy = heightAt(x, z);
  const rng = mulberry32(seed);
  const blobs = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < blobs; i++) {
    const fol = new THREE.Mesh(folGeo, new THREE.MeshLambertMaterial({ color: evergreen ? 0x356b40 : 0x5e8f46 }));
    const baseR = (1.5 + rng() * 0.7) * s;
    fol.scale.set(baseR, baseR * 0.82, baseR);
    fol.position.set((rng() - 0.5) * 1.4 * s, 1.1 * s, (rng() - 0.5) * 1.4 * s);
    fol.castShadow = true;
    g.add(fol); registerFoliage(fol);
    fol.userData.evergreen = evergreen;
    fol.userData.baseR = baseR;
    foliageMeshes.push(fol);
  }
  g.position.set(x, gy, z);
  scene.add(g);
}

// 窄口落叶灌木 + 夹口落叶树(标定值)
addShrub(25, -17.2, 1.55, false, 101);
addShrub(27, -15.5, 1.55, false, 102);
addDecidTree(23.0, -19.5, 1.25, 201);
addDecidTree(28.5, -13.5, 1.2, 202);

// 背景植被:确定性随机,避开平台/水池/窄口走廊
const rngScene = mulberry32(20260401);
function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
function clearSpot(x, z) {
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 4) return false;
  for (const p of PADS) if (Math.hypot(x - p.x, z - p.z) < p.r + 2) return false;
  if (distSeg(x, z, GAP.observer.x, GAP.observer.z, GAP.target.x, GAP.target.z) < 9) return false;
  return true;
}
let planted = 0, guard = 0;
while (planted < 34 && guard++ < 600) {
  const x = (rngScene() - 0.5) * (W - 24);
  const z = (rngScene() - 0.5) * (D - 24);
  if (!clearSpot(x, z)) continue;
  const onPeak = Math.hypot(x - PEAK.x, z - PEAK.z) < 30;
  const ever = onPeak || rngScene() < 0.32;
  const s = 0.85 + rngScene() * 0.9;
  if (ever) addEvergreen(x, z, s); else addDecidTree(x, z, s, 500 + planted * 7);
  planted++;
}
let shrubs = 0; guard = 0;
while (shrubs < 18 && guard++ < 400) {
  const x = (rngScene() - 0.5) * (W - 30);
  const z = (rngScene() - 0.5) * (D - 30);
  if (!clearSpot(x, z)) continue;
  addShrub(x, z, 0.8 + rngScene() * 0.7, rngScene() < 0.4, 900 + shrubs * 11);
  shrubs++;
}
// 沿线置石
const EAST_NODES0 = [[86, 18], [62, 10], [46, -2], [36, -8], [25, -17], [12, -28], [0, -40]];
const WEST_NODES0 = [[-86, 22], [-68, 18], [-56, 6], [-38, -8], [-22, -22], [-8, -33], [0, -40]];
[[70, 14, 1.8, 2.4], [44, -6, 1.5, 2.0], [16, -30, 1.7, 2.3],
 [-70, 20, 1.8, 2.5], [-44, -12, 1.6, 2.2], [-16, -28, 1.5, 2.0]]
  .forEach(([x, z, r, h]) => addRock(x, z, r, h));

/* ---------------- 季相更新 ---------------- */
const _c = new THREE.Color();
function applySeason(m) {
  const lf = leafFactor(m);
  for (const fol of foliageMeshes) {
    if (fol.userData.evergreen) {
      colAt(EVERG_COLOR_KEYS, m, _c);
      fol.material.color.copy(_c);
      fol.visible = true;
    } else {
      colAt(DECID_COLOR_KEYS, m, _c);
      fol.material.color.copy(_c);
      const sc = 0.25 + 0.75 * lf;          // 冬季叶冠收缩,露出枝干
      fol.scale.set(fol.userData.baseR * sc, fol.userData.baseR * 0.92 * sc, fol.userData.baseR * sc);
      fol.visible = lf > 0.08;
      fol.userData.curScale = sc;
    }
  }
  updateGroundColors(m);
}

/* ---------------- 游线 ---------------- */
const CROWD_COLORS = [
  [0.0, new THREE.Color(0x6fbf73)],
  [0.5, new THREE.Color(0xe0b15e)],
  [1.0, new THREE.Color(0xe06b5e)],
];
function crowdColor(t01, target) {
  for (let i = 0; i < CROWD_COLORS.length - 1; i++) {
    const [a, ca] = CROWD_COLORS[i], [b, cb] = CROWD_COLORS[i + 1];
    if (t01 <= b) return target.copy(ca).lerp(cb, (t01 - a) / (b - a));
  }
  return target.copy(CROWD_COLORS[2][1]);
}
const STOP_INTERVAL = 26;
const nodeMat = new THREE.MeshStandardMaterial({ color: 0xd8b36a, emissive: 0x6b4e1f, metalness: 0.4, roughness: 0.35 });
const poleMat = new THREE.MeshLambertMaterial({ color: 0xc9a86a });
const nodeGeo = new THREE.SphereGeometry(1.15, 14, 12);
const hitGeo = new THREE.SphereGeometry(3.0, 8, 8);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

function makeStopSprite(txt) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.beginPath(); ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,28,22,.85)'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#c9a86a'; ctx.stroke();
  ctx.fillStyle = '#f0e6cf'; ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, 32, 33);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
  sp.scale.set(3.4, 3.4, 1);
  return sp;
}

class TourRoute {
  constructor(name, nodes0, dim) {
    this.name = name;
    this.dim = dim;
    this.nodes = nodes0.map(([x, z]) => new THREE.Vector3(x, heightAt(x, z) + 0.6, z));
    this.group = new THREE.Group(); scene.add(this.group);
    this.markerGroup = new THREE.Group(); this.group.add(this.markerGroup);
    this.hitMeshes = [];
    this.tube = null;
    this.stopGroup = new THREE.Group(); this.group.add(this.stopGroup);
    this.metrics = { length: 0, stops: 0, density: 0, crowd: 0 };
    this.buildMarkers();
    this.rebuild();
  }
  buildMarkers() {
    this.nodes.forEach((n, i) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 6), poleMat);
      pole.position.set(n.x, heightAt(n.x, n.z) + 2, n.z);
      this.markerGroup.add(pole);
      const s = new THREE.Mesh(nodeGeo, nodeMat);
      s.position.copy(n); s.castShadow = true;
      s.userData.route = this; s.userData.idx = i;
      this.markerGroup.add(s);
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(n);
      hit.userData.route = this; hit.userData.idx = i;
      this.markerGroup.add(hit);
      this.hitMeshes.push(hit);
    });
  }
  setActive(active) {
    this.markerGroup.visible = active;
    if (this.tube) this.tube.material.opacity = active ? 0.96 : 0.35;
  }
  rebuild() {
    // 节点贴地
    for (const n of this.nodes) n.y = heightAt(n.x, n.z) + 0.6;
    const curve = new THREE.CatmullRomCurve3(this.nodes, false, 'centripetal', 0.5);
    const tubular = 140;
    const geo = new THREE.TubeGeometry(curve, tubular, 0.85, 8, false);
    // 指标
    const length = curve.getLength();
    const stops = Math.max(2, Math.round(length / STOP_INTERVAL) + 1);
    const density = stops / 2.4;                       // 场地折算 2.4 hm²
    const crowd = THREE.MathUtils.clamp((density - 1.0) / 4.2, 0.04, 1);
    this.metrics = { length, stops, density, crowd };
    // 顶点着色:按局部停留密度(取相邻节点间距越短越挤)
    const segLen = [];
    for (let i = 0; i < this.nodes.length - 1; i++) segLen.push(this.nodes[i].distanceTo(this.nodes[i + 1]));
    const maxSeg = Math.max(...segLen), minSeg = Math.min(...segLen);
    const col = new THREE.Color(), pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const p = new THREE.Vector3();
    for (let i = 0; i <= tubular; i++) {
      const u = i / tubular;
      curve.getPointAt(u, p);
      const segIdx = Math.min(Math.floor(u * segLen.length), segLen.length - 1);
      const localCrowd = 1 - (segLen[segIdx] - minSeg) / Math.max(maxSeg - minSeg, 0.001);
      const blended = crowd * 0.55 + localCrowd * 0.45;
      crowdColor(blended, col);
      for (let r = 0; r < 9; r++) {
        const vi = i * 9 + r;
        if (vi >= pos.count) break;
        colors[vi * 3] = col.r; colors[vi * 3 + 1] = col.g; colors[vi * 3 + 2] = col.b;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (this.tube) {
      this.group.remove(this.tube);
      this.tube.geometry.dispose();
    }
    this.tube = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: 0.96,
    }));
    this.group.add(this.tube);
    // 停留点
    while (this.stopGroup.children.length) this.stopGroup.remove(this.stopGroup.children[0]);
    for (let k = 0; k < stops; k++) {
      const u = stops === 1 ? 0 : k / (stops - 1);
      const pt = curve.getPointAt(u);
      const sp = makeStopSprite(String(k + 1));
      sp.position.set(pt.x, pt.y + 3.4, pt.z);
      this.stopGroup.add(sp);
    }
    this.curve = curve;
  }
  moveNode(idx, x, z) {
    if (idx === 0 || idx === this.nodes.length - 1) return false; // 首末节点固定
    this.nodes[idx].x = THREE.MathUtils.clamp(x, -W / 2 + 4, W / 2 - 4);
    this.nodes[idx].z = THREE.MathUtils.clamp(z, -D / 2 + 4, D / 2 - 4);
    this.rebuild();
    return true;
  }
  serialize() { return this.nodes.map(n => [n.x, n.z]); }
  deserialize(arr) {
    arr.forEach(([x, z], i) => { this.nodes[i].x = x; this.nodes[i].z = z; });
    this.rebuild();
  }
}

const eastRoute = new TourRoute('东门游线', EAST_NODES0, 0);
const westRoute = new TourRoute('西门游线', WEST_NODES0, 1);
let activeRoute = eastRoute;
westRoute.setActive(false);

/* ---------------- 视线分析 ---------------- */
const VIEWS = {
  east: [
    { name: '窄口望主峰(障/漏景)', ox: GAP.observer.x, oz: GAP.observer.z, tx: GAP.target.x, tz: GAP.target.z, tyOff: GAP.target.yOff, gap: true },
    { name: '曲径望江亭(对景)', ox: 62, oz: 10, tx: PAVILION.x, tz: PAVILION.z, tyOff: 4.5 },
    { name: '山口看侧峰', ox: 46, oz: -2, tx: 52, tz: -8, tyOff: 3.2 },
  ],
  west: [
    { name: '池畔望亭(水景对景)', ox: -56, oz: 6, tx: PAVILION.x, tz: PAVILION.z, tyOff: 4.5 },
    { name: '西门远眺主峰', ox: -68, oz: 18, tx: PEAK.x, tz: PEAK.z, tyOff: 5.5 },
    { name: '林梢看池(框景)', ox: -38, oz: -8, tx: POND.x, tz: POND.z, tyOff: 1.2 },
  ],
};
const sightGroup = new THREE.Group(); scene.add(sightGroup);
const sightRows = {};
const raycaster = new THREE.Raycaster();
const _vO = new THREE.Vector3(), _vT = new THREE.Vector3(), _dir = new THREE.Vector3();

function castView(v) {
  _vO.set(v.ox, heightAt(v.ox, v.oz) + 1.6, v.oz);
  _vT.set(v.tx, heightAt(v.tx, v.tz) + v.tyOff, v.tz);
  _dir.copy(_vT).sub(_vO);
  const dist = _dir.length();
  _dir.normalize();
  raycaster.set(_vO, _dir);
  raycaster.far = dist;
  const hits = raycaster.intersectObjects(occluders, true);
  let blocked = false, blocker = '';
  for (const h of hits) {
    let o = h.object;
    if (o.userData.foliage) {
      if (o.userData.evergreen) { blocked = true; blocker = '常绿树'; break; }
      if ((o.userData.curScale ?? 1) >= 0.35) { blocked = true; blocker = '落叶树叶冠'; break; }
      // 稀疏枝桠:漏景,不视为遮挡
    } else if (o.userData.solid) {
      blocked = true; blocker = o.geometry.type === 'DodecahedronGeometry' ? '置石' : '建筑/墙体'; break;
    }
  }
  return { blocked, blocker, dist, from: _vO.clone(), to: _vT.clone() };
}
function refreshSight() {
  const list = VIEWS[activeRoute === eastRoute ? 'east' : 'west'];
  const wrap = document.getElementById('sightList');
  wrap.innerHTML = '';
  list.forEach((v, i) => {
    const r = castView(v);
    if (sightRows[i]) sightGroup.remove(sightRows[i].line);
    const geo = new THREE.BufferGeometry().setFromPoints([r.from, r.to]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: r.blocked ? 0xe06b5e : 0x7be0a0, transparent: true, opacity: 0.95,
    }));
    sightGroup.add(line);
    sightRows[i] = { view: v, line, result: r };
    const row = document.createElement('div');
    row.className = 'sight-item';
    row.innerHTML = `<span class="sight-dot" style="background:${r.blocked ? '#e06b5e' : '#6fbf73'}"></span>
      <span class="nm">${v.name}</span>
      <span class="st">${r.blocked ? '障景 · ' + r.blocker : '漏景 · 可视'}</span>`;
    wrap.appendChild(row);
  });
  // 窄口边界工况卡片
  const gapView = VIEWS.east[0];
  const gr = castView(gapView);
  const lf = leafFactor(state.month);
  document.getElementById('gapState').textContent = gr.blocked ? '视线完全遮挡 · 障景' : '主峰可见 · 漏景';
  document.getElementById('gapState').style.color = gr.blocked ? '#e06b5e' : '#6fbf73';
  document.getElementById('gapSub').textContent =
    `当前叶量系数 ${lf.toFixed(2)}:${gr.blocked ? '灌木茂密夹峙,视线在窄口内被叶冠截断' : '灌木疏落,视线穿过石口直抵主峰山腰'}。` +
    `射线长 ${gr.dist.toFixed(1)}m,${gr.blocked ? '遮挡物=' + gr.blocker : '全程无有效遮挡'}。`;
}

/* ---------------- 状态与 UI 指标 ---------------- */
const state = { month: 7.0 };
const $ = id => document.getElementById(id);

function refreshMetrics() {
  const m = activeRoute.metrics;
  $('mLen').textContent = m.length.toFixed(1);
  $('mStops').textContent = m.stops;
  $('mDens').textContent = m.density.toFixed(2);
  const label = m.crowd < 0.34 ? '疏朗' : m.crowd < 0.67 ? '适中' : '密集';
  const mm = $('mCrowd');
  mm.textContent = label;
  mm.style.color = m.crowd < 0.34 ? 'var(--good)' : m.crowd < 0.67 ? 'var(--warn)' : 'var(--bad)';
  $('crowdDot').style.left = (m.crowd * 100).toFixed(1) + '%';
}
function setMonth(m, record) {
  state.month = THREE.MathUtils.clamp(m, 0, 12);
  $('seasonRange').value = Math.round(state.month * 100);
  $('seasonRead').textContent = state.month.toFixed(1) + '月';
  $('phenoTag').textContent = phenoTag(state.month);
  applySeason(state.month);
  refreshSight();
  if (record) history.pushState();
}

/* ---------------- 时间轴(历史快照) ---------------- */
const history = {
  frames: [], idx: 0, restoring: false,
  snapshot() {
    return {
      month: state.month,
      east: eastRoute.serialize(),
      west: westRoute.serialize(),
      eastLen: eastRoute.metrics.length,
      westLen: westRoute.metrics.length,
    };
  },
  pushState() {
    if (this.restoring) return;
    const snap = this.snapshot();
    this.frames.splice(this.idx + 1);
    this.frames.push(snap);
    if (this.frames.length > 80) this.frames.shift();
    this.idx = this.frames.length - 1;
    this.syncUI();
  },
  restore(i) {
    this.restoring = true;
    this.idx = THREE.MathUtils.clamp(i, 0, this.frames.length - 1);
    const s = this.frames[this.idx];
    setMonth(s.month, false);
    eastRoute.deserialize(s.east);
    westRoute.deserialize(s.west);
    refreshMetrics();
    this.restoring = false;
    this.syncUI();
    drawSpark();
  },
  syncUI() {
    const r = $('tlRange');
    r.max = Math.max(0, this.frames.length - 1);
    r.value = this.idx;
    $('tlInfo').textContent = `第 ${this.idx + 1} / ${this.frames.length} 帧`;
  },
  clear() {
    this.frames = [this.snapshot()];
    this.idx = 0; this.syncUI(); drawSpark();
  },
};
function drawSpark() {
  const cv = $('spark'), ctx = cv.getContext('2d');
  const Wp = cv.width, Hp = cv.height;
  ctx.clearRect(0, 0, Wp, Hp);
  const key = activeRoute === eastRoute ? 'eastLen' : 'westLen';
  const vals = history.frames.map(f => f[key]);
  const lo = Math.min(...vals) - 2, hi = Math.max(...vals) + 2;
  const X = i => history.frames.length === 1 ? Wp / 2 : (i / (history.frames.length - 1)) * (Wp - 10) + 5;
  const Y = v => Hp - 8 - ((v - lo) / (hi - lo)) * (Hp - 16);
  ctx.strokeStyle = 'rgba(201,168,106,.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  vals.forEach((v, i) => { i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)); });
  ctx.stroke();
  vals.forEach((v, i) => {
    ctx.beginPath();
    ctx.arc(X(i), Y(v), i === history.idx ? 3.2 : 1.8, 0, Math.PI * 2);
    ctx.fillStyle = i === history.idx ? '#f0d49a' : 'rgba(201,168,106,.5)';
    ctx.fill();
  });
}

/* ---------------- 简易轨道控制器 ---------------- */
const controls = {
  az: Math.atan2(DEFAULT_CAM.pos.x - DEFAULT_CAM.tgt.x, DEFAULT_CAM.pos.z - DEFAULT_CAM.tgt.z),
  el: 0.72, radius: DEFAULT_CAM.pos.distanceTo(DEFAULT_CAM.tgt),
  tgt: DEFAULT_CAM.tgt.clone(),
  enabled: true,
  update() {
    const h = Math.cos(this.el) * this.radius;
    camera.position.set(
      this.tgt.x + Math.sin(this.az) * h,
      this.tgt.y + Math.sin(this.el) * this.radius,
      this.tgt.z + Math.cos(this.az) * h);
    camera.lookAt(this.tgt);
  },
  reset() {
    this.az = Math.atan2(DEFAULT_CAM.pos.x - DEFAULT_CAM.tgt.x, DEFAULT_CAM.pos.z - DEFAULT_CAM.tgt.z);
    this.el = 0.72; this.radius = DEFAULT_CAM.pos.distanceTo(DEFAULT_CAM.tgt);
    this.tgt.copy(DEFAULT_CAM.tgt);
  },
};
controls.update();

/* ---------------- 节点拖拽 ---------------- */
const rayPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const drag = { active: false, route: null, idx: -1 };
let downPt = null;

function pointerPos(e) {
  if (e.changedTouches && e.changedTouches.length) return e.changedTouches[0];
  if (e.touches && e.touches.length) return e.touches[0];
  return e;
}
function onPointerDown(e) {
  if (comparing) return;
  const p = pointerPos(e);
  const ndc = new THREE.Vector2(
    (p.clientX / window.innerWidth) * 2 - 1,
    -(p.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(activeRoute.hitMeshes, false);
  if (hits.length) {
    const ud = hits[0].object.userData;
    if (ud.idx === 0 || ud.idx === ud.route.nodes.length - 1) return; // 首末固定
    drag.active = true; drag.route = ud.route; drag.idx = ud.idx;
    controls.enabled = false;
    renderer.domElement.style.cursor = 'grabbing';
    downPt = { x: p.clientX, y: p.clientY };
    e.preventDefault();
  } else {
    downPt = { x: p.clientX, y: p.clientY, orbiting: true };
  }
}
function onPointerMove(e) {
  const p = pointerPos(e);
  if (drag.active) {
    const ndc = new THREE.Vector2(
      (p.clientX / window.innerWidth) * 2 - 1,
      -(p.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(rayPlane, hit)) {
      drag.route.moveNode(drag.idx, hit.x, hit.z);
      refreshMetrics();
      refreshSight();
    }
    e.preventDefault();
    return;
  }
  if (downPt && downPt.orbiting) {
    const dx = p.clientX - downPt.x, dy = p.clientY - downPt.y;
    controls.az -= dx * 0.005;
    controls.el = THREE.MathUtils.clamp(controls.el + dy * 0.004, 0.12, 1.45);
    downPt.x = p.clientX; downPt.y = p.clientY;
  }
}
function onPointerUp() {
  if (drag.active) {
    drag.active = false; controls.enabled = true;
    renderer.domElement.style.cursor = '';
    history.pushState();
    refreshSight();
    drawSpark();
  }
  downPt = null;
}
renderer.domElement.addEventListener('mousedown', onPointerDown);
window.addEventListener('mousemove', onPointerMove);
window.addEventListener('mouseup', onPointerUp);
renderer.domElement.addEventListener('touchstart', onPointerDown, { passive: false });
window.addEventListener('touchmove', onPointerMove, { passive: false });
window.addEventListener('touchend', onPointerUp);
renderer.domElement.addEventListener('wheel', (e) => {
  controls.radius = THREE.MathUtils.clamp(controls.radius * (1 + e.deltaY * 0.001), 35, 280);
  e.preventDefault();
}, { passive: false });

/* ---------------- 分屏对照 ---------------- */
let comparing = false;
const camEast = new THREE.PerspectiveCamera();
const camWest = new THREE.PerspectiveCamera();
function frameGateCamera(cam, gx, gz, tx, tz) {
  const gy = heightAt(gx, gz);
  cam.position.set(gx, gy + 7.5, gz + 6);
  cam.lookAt(tx, heightAt(tx, tz) + 4, tz);
  cam.fov = 50;
}
function toggleCompare(on) {
  comparing = on;
  document.body.classList.toggle('comparing', on);
  $('btnCompare').classList.toggle('active', on);
  sightGroup.visible = !on;
  if (!on) { controls.update(); }
}

/* ---------------- UI 事件 ---------------- */
$('seasonRange').addEventListener('input', e => setMonth(Number(e.target.value) / 100, true));
document.querySelectorAll('[data-m]').forEach(b =>
  b.addEventListener('click', () => setMonth(Number(b.dataset.m), true)));

function switchRoute(r) {
  activeRoute = r;
  eastRoute.setActive(r === eastRoute);
  westRoute.setActive(r === westRoute);
  $('btnEast').classList.toggle('active', r === eastRoute);
  $('btnWest').classList.toggle('active', r === westRoute);
  refreshMetrics();
  refreshSight();
  drawSpark();
}
$('btnEast').addEventListener('click', () => { if (comparing) toggleCompare(false); switchRoute(eastRoute); });
$('btnWest').addEventListener('click', () => { if (comparing) toggleCompare(false); switchRoute(westRoute); });
$('btnCompare').addEventListener('click', () => toggleCompare(!comparing));
$('btnResetCam').addEventListener('click', () => { if (comparing) toggleCompare(false); controls.reset(); });

let playing = false;
$('btnPlay').addEventListener('click', () => {
  playing = !playing;
  lastHistMonth = -1;
  $('btnPlay').textContent = playing ? '⏸ 暂停演示' : '▶ 自动演示';
});
$('tlRange').addEventListener('input', e => history.restore(Number(e.target.value)));
$('btnClearHist').addEventListener('click', () => history.clear());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ---------------- 启动 ---------------- */
applySeason(state.month);
refreshMetrics();
history.frames.push(history.snapshot());
history.syncUI();
refreshSight();
drawSpark();

let lastT = performance.now();
let lastHistMonth = -1;
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  if (playing) {
    let m = state.month + dt * 0.9;
    if (m >= 12) m = 0;
    setMonth(m, false);
    if (Math.abs(m - lastHistMonth) >= 0.8 || m < lastHistMonth) { // 跨年回绕也记录
      history.pushState();
      lastHistMonth = m;
    }
  }
  water.material.opacity = 0.78 + Math.sin(now * 0.0012) * 0.05;

  if (comparing) {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setScissorTest(true);
    // 东门
    frameGateCamera(camEast, 86, 18, PAVILION.x, PAVILION.z);
    camEast.aspect = (w / 2) / h; camEast.updateProjectionMatrix();
    renderer.setViewport(0, 0, w / 2, h);
    renderer.setScissor(0, 0, w / 2, h);
    renderer.render(scene, camEast);
    // 西门
    frameGateCamera(camWest, -86, 22, PAVILION.x, PAVILION.z);
    camWest.aspect = (w / 2) / h; camWest.updateProjectionMatrix();
    renderer.setViewport(w / 2, 0, w / 2, h);
    renderer.setScissor(w / 2, 0, w / 2, h);
    renderer.render(scene, camWest);
    renderer.setScissorTest(false);
  } else {
    controls.update();
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    renderer.render(scene, camera);
  }
}
requestAnimationFrame(animate);
