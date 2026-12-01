import * as THREE from './vendor/three.module.js';
import { OrbitLite } from './orbit-lite.js';
import {
  initManifold, performOsteotomy, distalMatrix, buildWedge, hingePoint, C,
} from './geometry.js';
import {
  MECH, effectiveLeverArm, axisOffsetMm, sensitivityPerDeg,
  landmarks, preOpLandmarks, postOpLandmarks,
} from './mechanics.js';

// ---------------- 状态 ----------------
const qs = new URLSearchParams(location.search);
const state = {
  theta: parseFloat(qs.get('theta') ?? '12'),
  thickness: parseFloat(qs.get('t') ?? '4'),
  closed: qs.get('closed') === '1',
  busy: false,
  queued: null,
};

// ---------------- three 基础 ----------------
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(view.clientWidth, view.clientHeight);
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f141b);
const camera = new THREE.PerspectiveCamera(42, 1, 1, 1000);
camera.position.set(46, 22, 215);
const orbit = new OrbitLite(camera, renderer.domElement);
orbit.target.set(0, 20, 0);
camera.lookAt(orbit.target);

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.1);
key.position.set(60, 120, 90);
scene.add(key);
const fill = new THREE.DirectionalLight(0x9fc6ff, 0.45);
fill.position.set(-70, -30, -60);
scene.add(fill);

const grid = new THREE.GridHelper(160, 16, 0x2b3a4d, 0x1c2735);
grid.position.y = C.epiBottom - 6;
scene.add(grid);
// ---------------- 材质 ----------------
const matDia = new THREE.MeshStandardMaterial({ color: 0xe8d9b8, roughness: 0.75, metalness: 0.05 });
const matEpi = new THREE.MeshStandardMaterial({ color: 0xf0e2c2, roughness: 0.7, metalness: 0.05 });
const matPhy = new THREE.MeshStandardMaterial({
  color: 0x5aaaff, roughness: 0.3, transparent: true, opacity: 0.6,
  depthWrite: false, side: THREE.DoubleSide,
});
const matWedge = new THREE.MeshStandardMaterial({
  color: 0xff5a50, roughness: 0.4, transparent: true, opacity: 0.28, depthWrite: false,
});
const matCut = new THREE.MeshStandardMaterial({
  color: 0xffb59e, roughness: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
});
const matAxisPre = new THREE.LineBasicMaterial({ color: 0x8fa3b8, transparent: true, opacity: 0.6 });
const matAxisPost = new THREE.LineBasicMaterial({ color: 0xff5a50, linewidth: 2 });
const matOffset = new THREE.LineBasicMaterial({ color: 0xffd166, linewidth: 2 });
const matHinge = new THREE.MeshStandardMaterial({ color: 0x66ffcc, emissive: 0x1a6b54 });

// ---------------- 组 ----------------
const boneGroup = new THREE.Group();
scene.add(boneGroup);
const axisGroup = new THREE.Group();
scene.add(axisGroup);
const markerGroup = new THREE.Group();
scene.add(markerGroup);

const segMaterials = { diaphysis: matDia, physis: matPhy, epiphysis: matEpi };

function manifoldToBuffer(man) {
  const m = man.getMesh();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.vertProperties.slice(0, m.numVert * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(m.triVerts.slice(), 1));
  geo.computeVertexNormals();
  return geo;
}

function addFragmentMesh(man, material, parent) {
  const geo = manifoldToBuffer(man);
  const mesh = new THREE.Mesh(geo, material);
  parent.add(mesh);
  // 截骨面轮廓边线（仅高亮切面，弱化普通棱）
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 40),
    new THREE.LineBasicMaterial({ color: 0xd96a4f, transparent: true, opacity: 0.55 }));
  parent.add(edges);
  return mesh;
}

function clearGroup(g) {
  for (const child of [...g.children]) {
    child.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    g.remove(child);
  }
}

function lineFrom(a, b, material) {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(a.x, a.y, a.z ?? 0), new THREE.Vector3(b.x, b.y, b.z ?? 0),
  ]);
  return new THREE.Line(g, material);
}

function sphereAt(p, r, color, emissive = 0x000000) {
  const s = new THREE.Mesh(
    new THREE.SphereGeometry(r, 18, 14),
    new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.4 }));
  s.position.set(p.x, p.y, p.z ?? 0);
  return s;
}

// ---------------- 重建管线 ----------------
let rebuildTimer = 0;
function scheduleRebuild() {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(runRebuild, 120);
}

async function runRebuild() {
  if (state.busy) { state.queued = true; return; }
  state.busy = true;
  setStatus('正在执行布尔差集（manifold-3d）…');
  // 让 UI 先刷新
  await new Promise((r) => setTimeout(r, 20));
  let payload;
  try {
    payload = performOsteotomy(state.thickness, state.theta);
  } catch (e) {
    console.error(e);
    setStatus('布尔运算失败：' + e.message);
    state.busy = false;
    return;
  }
  renderScene(payload);
  updateReadouts();
  updateSchematic();
  setStatus('');
  state.busy = false;
  if (state.queued) { state.queued = false; runRebuild(); }
}

function renderScene(payload) {
  clearGroup(boneGroup);
  clearGroup(axisGroup);
  clearGroup(markerGroup);

  const { result, wedge, hinge } = payload;
  // 远端姿态：术前外翻；闭合时外翻后内旋 θ
  const distMat = distalMatrix(hinge, payload.valgusDeg, state.theta, state.closed);

  // 远端碎块容器（整体绕铰链旋转）
  const distalGroup = new THREE.Group();
  boneGroup.add(distalGroup);
  const proximalGroup = new THREE.Group();
  boneGroup.add(proximalGroup);

  for (const [name, parts] of Object.entries(result)) {
    const mat = segMaterials[name];
    for (const man of parts.proximal) addFragmentMesh(man, mat, proximalGroup);
    for (const man of parts.distal) addFragmentMesh(man, mat, distalGroup);
  }
  distalGroup.matrixAutoUpdate = false;
  distalGroup.matrix.fromArray(distMat);

  // 楔形块：术前半透明显示（可视化用短刀，仅覆盖骨径）；闭合后“实时消失”
  if (!state.closed && state.theta > 0.05) {
    const viewWedge = buildWedge(state.theta, hinge, 30);
    const ghost = new THREE.Mesh(manifoldToBuffer(viewWedge), matWedge);
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(ghost.geometry, 20),
      new THREE.LineBasicMaterial({ color: 0xff5a50, transparent: true, opacity: 0.75 }));
    boneGroup.add(ghost);
    boneGroup.add(edge);
  }

  // 铰链点
  markerGroup.add(sphereAt(hinge, 1.6, 0x66ffcc, 0x123f33));

  // 标志点与力线
  const lm = landmarks(hinge, state.thickness);
  const pre = preOpLandmarks(lm, hinge, payload.valgusDeg);
  const post = postOpLandmarks(lm, hinge, payload.valgusDeg, state.theta);

  // 术前力线（始终淡显作对照）
  axisGroup.add(lineFrom(pre.hip, pre.ankle, matAxisPre));
  axisGroup.add(sphereAt(pre.hip, 1.8, 0x8fa3b8));
  axisGroup.add(sphereAt(pre.ankle, 1.8, 0x8fa3b8));

  // 闭合后的力线与偏移
  if (state.closed) {
    axisGroup.add(lineFrom(post.hip, post.ankle, matAxisPost));
    axisGroup.add(sphereAt(post.hip, 2.0, 0xff5a50, 0x5a1410));
    axisGroup.add(sphereAt(post.ankle, 2.0, 0xff5a50, 0x5a1410));
    // 膝中心/偏移标注前移到骨体前方（z+），避免被骨面遮挡
    const kneeF = { ...post.knee, z: 20 };
    const foot = projectPointToLine(post.knee, post.hip, post.ankle);
    const footF = { ...foot, z: 20 };
    axisGroup.add(sphereAt(kneeF, 2.6, 0xffd166, 0x5a4400));
    axisGroup.add(lineFrom(kneeF, footF, matOffset));
    axisGroup.add(sphereAt(footF, 1.4, 0xffd166));
  } else {
    axisGroup.add(sphereAt({ ...pre.knee, z: 20 }, 2.2, 0xffd166, 0x4a3800));
  }

  // 楔形刀拖动手柄（仅术前显示）
  if (!state.closed) buildHandle(hinge);
}

function projectPointToLine(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const wx = p.x - a.x, wy = p.y - a.y;
  const t = (wx * vx + wy * vy) / (vx * vx + vy * vy);
  return { x: a.x + t * vx, y: a.y + t * vy, z: 0 };
}

// ---------------- 楔形刀拖动手柄（冠状面） ----------------
let handleGroup, dragPlane;
function buildHandle(hinge) {
  if (handleGroup) markerGroup.remove(handleGroup);
  handleGroup = new THREE.Group();
  const th = (state.theta * Math.PI) / 180;
  const L = C.wedgeReach * 0.55;
  // 切面2 方向线：向远侧（-y）张开
  const dirEnd = {
    x: hinge.x + L * Math.cos(th),
    y: hinge.y - L * Math.sin(th),
    z: 0,
  };
  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(hinge.x, hinge.y, 0),
    new THREE.Vector3(dirEnd.x, dirEnd.y, 0),
  ]);
  handleGroup.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xff5a50 })));
  // 手柄球（可拖）
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xff5a50, emissive: 0x661108, roughness: 0.35 }));
  ball.position.set(dirEnd.x, dirEnd.y, 0);
  ball.userData.draggable = true;
  handleGroup.add(ball);
  markerGroup.add(handleGroup);
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let dragging = false;
dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z=0 冠状面

renderer.domElement.addEventListener('pointerdown', (e) => {
  const ball = handleGroup?.children.find((o) => o.userData.draggable);
  if (!ball) return;
  pointerFromEvent(e);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(ball, false);
  if (hit.length) {
    dragging = true;
    orbit.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
  }
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  pointerFromEvent(e);
  raycaster.setFromCamera(pointer, camera);
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(dragPlane, hit)) {
    const hinge = hingePoint(state.thickness);
    // 楔形向 -y 张开：取相对 +x 轴的负角度，换算为正的截骨角
    let ang = Math.atan2(-(hit.y - hinge.y), hit.x - hinge.x);
    let deg = (ang * 180) / Math.PI;
    deg = THREE.MathUtils.clamp(deg, 0, 25);
    if (Math.abs(deg - state.theta) > 0.05) {
      state.theta = Math.round(deg * 2) / 2;
      thetaSlider.value = state.theta;
      thetaVal.textContent = state.theta.toFixed(1);
      scheduleRebuild();
    }
  }
});
window.addEventListener('pointerup', () => {
  if (dragging) { dragging = false; orbit.enabled = true; }
});

function pointerFromEvent(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
}

// ---------------- 读数 ----------------
const thetaSlider = document.getElementById('theta');
const thickSlider = document.getElementById('thick');
const thetaVal = document.getElementById('thetaVal');
const thickVal = document.getElementById('thickVal');
const offsetVal = document.getElementById('offsetVal');
const leverVal = document.getElementById('leverVal');
const sensVal = document.getElementById('sensVal');
const offsetDir = document.getElementById('offsetDir');

function updateReadouts() {
  const t = state.thickness, th = state.theta;
  const D = effectiveLeverArm(t);
  const delta = axisOffsetMm(t, th);
  const sens = sensitivityPerDeg(t, th);
  leverVal.textContent = D.toFixed(1);
  offsetVal.textContent = delta.toFixed(1);
  sensVal.textContent = sens.toFixed(2);
  offsetDir.textContent = th < 0.05 ? '—' : '内侧';
  thetaVal.textContent = th.toFixed(1);
  thickVal.textContent = t.toFixed(1);
}

// ---------------- 2D 冠状面示意 ----------------
const svg = document.getElementById('schematic');
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function updateSchematic() {
  svg.innerHTML = '';
  const hinge = hingePoint(state.thickness);
  const lm = landmarks(hinge, state.thickness);
  const pre = preOpLandmarks(lm, hinge, C.valgusDeg);
  const post = postOpLandmarks(lm, hinge, C.valgusDeg, state.theta);

  // 世界 mm -> svg（y 翻转）。覆盖 y∈[-70, 90]
  const s = 1.3, ox = 150, oy = 118;
  const X = (p) => ox + p.x * s;
  const Y = (p) => oy - p.y * s;
  const distalAngle = state.closed ? state.theta - C.valgusDeg : -C.valgusDeg;
  const t = state.thickness;

  // 近端骨干（固定）
  svg.appendChild(el('polygon', {
    points: `${X({x:-8,y:80})},${Y({x:-8,y:80})} ${X({x:8,y:80})},${Y({x:8,y:80})} ${X({x:11,y:0})},${Y({x:11,y:0})} ${X({x:-11,y:0})},${Y({x:-11,y:0})}`,
    fill: 'rgba(232,217,184,.92)', stroke: '#b89a6c',
  }));
  // 远端块轮廓（生长板+骨骺），随姿态绕铰链旋转
  const dPts = [
    rotateXY({ x: -11, y: 0 }, hinge, distalAngle),
    rotateXY({ x: 11, y: 0 }, hinge, distalAngle),
    rotateXY({ x: 15.5, y: -25 }, hinge, distalAngle),
    rotateXY({ x: -15.5, y: -25 }, hinge, distalAngle),
  ];
  svg.appendChild(el('polygon', {
    points: dPts.map((p) => `${X(p)},${Y(p)}`).join(' '),
    fill: 'rgba(240,226,194,.85)', stroke: '#caa978',
  }));
  // 生长板薄层（远端块近侧，厚度随滑块）
  const pa = rotateXY({ x: -11.2, y: 0 }, hinge, distalAngle);
  const pb = rotateXY({ x: 11.2, y: 0 }, hinge, distalAngle);
  const pc = rotateXY({ x: 11.2, y: -t }, hinge, distalAngle);
  const pd = rotateXY({ x: -11.2, y: -t }, hinge, distalAngle);
  svg.appendChild(el('polygon', {
    points: [pa, pb, pc, pd].map((p) => `${X(p)},${Y(p)}`).join(' '),
    fill: 'rgba(90,170,255,.45)', stroke: '#5aaaff',
  }));

  // 楔形区域（术前，向 -y 张开）
  if (!state.closed && state.theta > 0.05) {
    const th = state.theta * Math.PI / 180;
    const w = 26;
    const tri = [
      { x: hinge.x, y: hinge.y },
      { x: hinge.x + w, y: hinge.y },
      { x: hinge.x + w * Math.cos(th), y: hinge.y - w * Math.sin(th) },
    ];
    svg.appendChild(el('polygon', {
      points: tri.map((p) => `${X(p)},${Y(p)}`).join(' '),
      fill: 'rgba(255,90,80,.35)', stroke: '#ff5a50',
    }));
  }

  // 铰链
  svg.appendChild(el('circle', { cx: X(hinge), cy: Y(hinge), r: 4, fill: '#66ffcc' }));
  // 术前力线（虚线对照）
  svg.appendChild(el('line', { x1: X(pre.hip), y1: Y(pre.hip), x2: X(pre.ankle), y2: Y(pre.ankle), stroke: '#8fa3b8', 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }));
  if (state.closed) {
    svg.appendChild(el('line', { x1: X(post.hip), y1: Y(post.hip), x2: X(post.ankle), y2: Y(post.ankle), stroke: '#ff5a50', 'stroke-width': 2 }));
    const foot = projectPointToLine(post.knee, post.hip, post.ankle);
    svg.appendChild(el('line', { x1: X(post.knee), y1: Y(post.knee), x2: X(foot), y2: Y(foot), stroke: '#ffd166', 'stroke-width': 2.5 }));
    svg.appendChild(el('circle', { cx: X(post.knee), cy: Y(post.knee), r: 3.5, fill: '#ffd166' }));
  }
  addText('髋', X(pre.hip), Y(pre.hip) + 12);
  addText('踝', X(pre.ankle) + 10, Y(pre.ankle) + 4);
  addText('铰链', X(hinge) - 28, Y(hinge) - 6);
  addText(`δ=${axisOffsetMm(state.thickness, state.theta).toFixed(1)} mm`, 150, 242, '#ffd166');
}

function addText(txt, x, y, color = '#cfe0f2') {
  const t = el('text', { x, y, fill: color, 'font-size': 11, 'text-anchor': 'middle' });
  t.textContent = txt;
  svg.appendChild(t);
}

function rotateXY(p, hinge, deg) {
  const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  const dx = p.x - hinge.x, dy = p.y - hinge.y;
  return { x: hinge.x + c * dx - s * dy, y: hinge.y + s * dx + c * dy };
}

// ---------------- UI 事件 ----------------
thetaSlider.value = state.theta;
thickSlider.value = state.thickness;
const closeBtn = document.getElementById('toggleClose');
closeBtn.textContent = state.closed ? '张开（回到术前）' : '闭合截骨间隙';
thetaSlider.addEventListener('input', () => {
  state.theta = parseFloat(thetaSlider.value);
  thetaVal.textContent = state.theta.toFixed(1);
  scheduleRebuild();
});
thickSlider.addEventListener('input', () => {
  state.thickness = parseFloat(thickSlider.value);
  thickVal.textContent = state.thickness.toFixed(1);
  scheduleRebuild();
});
document.getElementById('toggleClose').addEventListener('click', (e) => {
  state.closed = !state.closed;
  e.target.textContent = state.closed ? '张开（回到术前）' : '闭合截骨间隙';
  scheduleRebuild();
});
document.getElementById('reset').addEventListener('click', () => {
  state.theta = 12; state.thickness = 4; state.closed = false;
  thetaSlider.value = 12; thickSlider.value = 4;
  document.getElementById('toggleClose').textContent = '闭合截骨间隙';
  camera.position.set(46, 22, 215);
  orbit.target.set(0, 20, 0);
  camera.lookAt(orbit.target);
  scheduleRebuild();
});

function setStatus(txt) {
  document.getElementById('status').textContent =
    txt || '左键旋转 · 右键平移 · 滚轮缩放 · 拖动红色手柄调整截骨角度';
}

// ---------------- 渲染循环 ----------------
function resize() {
  camera.aspect = view.clientWidth / view.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(view.clientWidth, view.clientHeight);
}
window.addEventListener('resize', resize);
resize();

function loop() {
  requestAnimationFrame(loop);
  renderer.render(scene, camera);
}
loop();

// 启动
initManifold().then(() => {
  setStatus('Manifold WASM 就绪，正在构建骨模型…');
  runRebuild();
}).catch((e) => {
  setStatus('Manifold 初始化失败：' + e.message);
  console.error(e);
});
