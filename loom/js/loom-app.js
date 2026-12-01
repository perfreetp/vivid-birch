/*!
 * loom-app.js — 小样织机 Babylon.js 渲染与交互
 * 依赖：vendor/babylon.js（UMD 全局 BABYLON）、js/weave-model.js（全局 WeaveModel）
 */
(function () {
  'use strict';

  function showFatal(msg) {
    const box = document.getElementById('fatal');
    if (box) { box.hidden = false; box.textContent = '启动/运行错误：\n' + msg; }
    const loading = document.getElementById('loading');
    if (loading) loading.style.display = 'none';
  }
  window.addEventListener('error', function (e) {
    showFatal((e.message || '未知错误') + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    showFatal('Promise 错误：' + (e.reason && e.reason.stack ? e.reason.stack : e.reason));
  });

  if (!window.BABYLON) { showFatal('Babylon.js 未加载：请确认 vendor/babylon.js 存在（需通过本地静态服务器或直接打开 index.html）。'); return; }
  if (!window.WeaveModel) { showFatal('weave-model.js 未加载。'); return; }

  const B = window.BABYLON;
  const WeaveModel = window.WeaveModel.WeaveModel;

  const $ = function (id) { return document.getElementById(id); };
  const canvas = $('renderCanvas');
  const labelsLayer = $('labels');

  /* ================= 常量 / 状态 ================= */
  const FRAME = {
    backZ: 10.6,          // 后经轴位置（+Z 远处）
    frontZ: -30.5,        // 前卷布辊位置（-Z 近处）
    postBackZ: 11.3,
    postFrontZ: -31.2,
    halfW: 8.8,           // 机架半宽
    topY: 2.45,
    baseY: -2.95,
    beamY: -0.55,
    beamR: 0.575,
    floorY: -3.5,
  };
  const SEED_PLAIN = 8;
  const BEAT_MS = 560;

  const urlParams = new URLSearchParams(location.search);
  const numParam = function (k, d) { const v = parseFloat(urlParams.get(k)); return isFinite(v) ? v : d; };

  const model = new WeaveModel({
    widthCm: 14,
    warpDensity: numParam('wd', 28),
    weftDensity: numParam('pd', 24),
    beatForce: numParam('force', 0.8),
    yarnRadius: 0.055,
    maxPicks: 72,
  });

  let continuous = false;
  let runToken = 0;
  let beat = null;                 // 当前打纬动画状态
  let selected = null;             // 当前选中交织点 info
  let camTween = null;
  let labelItems = [];
  let pulseMats = [];

  /* ================= 引擎 / 场景 ================= */
  const engine = new B.Engine(canvas, true, { stencil: true, antialias: true, preserveDrawingBuffer: false }, true);
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.052, 0.066, 0.086, 1);
  scene.ambientColor = new B.Color3(0.16, 0.18, 0.22);

  // 本构建的 alpha 约定：相机位置 x∝cosα、z∝sinα。
  // alpha=-π/2 → 相机在 -Z 侧（织口生长方向的前方），X（经纱/幅宽）横铺屏幕、
  // Z（纬序）纵向排布，最利于观察斜纹一纬一纬长出。
  const camera = new B.ArcRotateCamera(
    'loomCam', -Math.PI / 2, 0.62, 18,
    new B.Vector3(0, 0.15, -1.6), scene
  );
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 7;
  camera.upperRadiusLimit = 80;
  camera.lowerBetaLimit = 0.12;
  camera.upperBetaLimit = 1.52;
  camera.wheelDeltaPercentage = 0.012;
  camera.pinchDeltaPercentage = 0.012;
  camera.inertia = 0.82;
  camera.minZ = 0.08;
  camera.maxZ = 220;
  canvas.style.cursor = 'grab';

  /* ---------- 灯光 ---------- */
  const hemi = new B.HemisphericLight('hemi', new B.Vector3(0.25, 1, 0.35), scene);
  hemi.intensity = 0.62;
  hemi.groundColor = new B.Color3(0.16, 0.19, 0.26);

  const keyLight = new B.DirectionalLight('key', new B.Vector3(-0.5, -1, 0.42), scene);
  keyLight.position = new B.Vector3(16, 24, -20);
  keyLight.intensity = 1.05;

  const fillLight = new B.DirectionalLight('fill', new B.Vector3(0.6, -0.55, -0.5), scene);
  fillLight.position = new B.Vector3(-15, 11, 13);
  fillLight.intensity = 0.35;

  const shadowGen = new B.ShadowGenerator(2048, keyLight);
  shadowGen.bias = 0.0006;
  shadowGen.useBlurExponentialShadowMap = true;
  shadowGen.blurKernel = 14;
  shadowGen.darkness = 0.35;

  /* ================= 材质 ================= */
  const matWarp = new B.StandardMaterial('matWarp', scene);
  matWarp.diffuseColor = new B.Color3(0.93, 0.88, 0.76);
  matWarp.specularColor = new B.Color3(0.30, 0.28, 0.24);
  matWarp.specularPower = 26;

  const matWarpRoll = new B.StandardMaterial('matWarpRoll', scene);
  matWarpRoll.diffuseColor = new B.Color3(0.80, 0.74, 0.60);
  matWarpRoll.specularColor = new B.Color3(0.12, 0.11, 0.10);
  matWarpRoll.specularPower = 12;

  const matWeft = new B.StandardMaterial('matWeft', scene);
  matWeft.diffuseColor = new B.Color3(0.20, 0.38, 0.86);
  matWeft.specularColor = new B.Color3(0.55, 0.65, 0.95);
  matWeft.specularPower = 40;

  const matWood = new B.StandardMaterial('matWood', scene);
  matWood.diffuseColor = new B.Color3(0.52, 0.33, 0.16);
  matWood.specularColor = new B.Color3(0.16, 0.11, 0.06);
  matWood.specularPower = 18;

  const matWoodDark = new B.StandardMaterial('matWoodDark', scene);
  matWoodDark.diffuseColor = new B.Color3(0.36, 0.22, 0.11);
  matWoodDark.specularColor = new B.Color3(0.10, 0.07, 0.04);
  matWoodDark.specularPower = 14;

  const matSteel = new B.StandardMaterial('matSteel', scene);
  matSteel.diffuseColor = new B.Color3(0.62, 0.68, 0.76);
  matSteel.specularColor = new B.Color3(0.95, 0.97, 1.0);
  matSteel.specularPower = 90;

  const matFloor = new B.StandardMaterial('matFloor', scene);
  matFloor.diffuseColor = new B.Color3(0.052, 0.062, 0.082);
  matFloor.specularColor = new B.Color3(0.03, 0.04, 0.06);
  matFloor.specularPower = 6;

  const matGold = new B.StandardMaterial('matGoldMarker', scene);
  matGold.diffuseColor = new B.Color3(0.95, 0.70, 0.16);
  matGold.emissiveColor = new B.Color3(0.85, 0.58, 0.08);
  matGold.specularColor = new B.Color3(0, 0, 0);

  const matCyan = new B.StandardMaterial('matCyanMarker', scene);
  matCyan.diffuseColor = new B.Color3(0.30, 0.85, 0.95);
  matCyan.emissiveColor = new B.Color3(0.16, 0.62, 0.72);
  matCyan.specularColor = new B.Color3(0, 0, 0);
  matCyan.alpha = 0.62;

  const matRing = new B.StandardMaterial('matRing', scene);
  matRing.diffuseColor = new B.Color3(1.0, 0.83, 0.25);
  matRing.emissiveColor = new B.Color3(0.95, 0.68, 0.10);
  matRing.specularColor = new B.Color3(0, 0, 0);

  /* ================= 工具 ================= */
  function box(name, w, h, d, x, y, z, mat, parent) {
    const m = B.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    if (mat) m.material = mat;
    if (parent) m.parent = parent;
    m.receiveShadow = true;
    shadowGen.addShadowCaster(m);
    return m;
  }

  function cylX(name, radius, length, x, y, z, mat, tess) {
    const m = B.MeshBuilder.CreateCylinder(name, { height: length, diameter: radius * 2, tessellation: tess || 24 }, scene);
    m.rotation.z = Math.PI / 2;
    m.position.set(x, y, z);
    if (mat) m.material = mat;
    m.receiveShadow = true;
    shadowGen.addShadowCaster(m);
    return m;
  }

  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /** 自研均匀 Catmull-Rom 密采样（不依赖该 UMD 包未导出的 CatmullRomCurve3），
   *  输出 B.Vector3 点列供 CreateTube 使用；控制点即各交织点。 */
  function catmullSample(ctrl, perSeg) {
    const n = ctrl.length;
    const out = [];
    const at = function (k) { return ctrl[Math.max(0, Math.min(n - 1, k))]; };
    for (let i = 0; i < n - 1; i++) {
      const p0 = at(i - 1), p1 = ctrl[i], p2 = ctrl[i + 1], p3 = at(i + 2);
      for (let s = 0; s < perSeg; s++) {
        const t = s / perSeg, t2 = t * t, t3 = t2 * t;
        const h = function (a, b, c, d) {
          return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 +
                        (-a + 3 * b - 3 * c + d) * t3);
        };
        out.push(new B.Vector3(
          h(p0.x, p1.x, p2.x, p3.x),
          h(p0.y, p1.y, p2.y, p3.y),
          h(p0.z, p1.z, p2.z, p3.z)
        ));
      }
    }
    out.push(ctrl[n - 1].clone());
    return out;
  }
  function smoothPath(ctrlPoints) {
    if (ctrlPoints.length < 3) return ctrlPoints.slice();
    return catmullSample(ctrlPoints, 6);
  }

  /* ================= 机架 ================= */
  function buildFrame() {
    // 地面
    const floor = B.MeshBuilder.CreatePlane('floor', { width: 220, height: 220 }, scene);
    floor.rotation.x = Math.PI / 2;
    floor.position.y = FRAME.floorY;
    floor.material = matFloor;
    floor.receiveShadow = true;

    const zc = (FRAME.postBackZ + FRAME.postFrontZ) / 2;
    const railLen = FRAME.postBackZ - FRAME.postFrontZ + 0.6;

    // 四根立柱 + 脚垫
    [FRAME.postBackZ, FRAME.postFrontZ].forEach(function (z) {
      [-FRAME.halfW, FRAME.halfW].forEach(function (x) {
        box('post', 0.55, 6.1, 0.55, x, -0.42, z, matWoodDark);
        box('foot', 0.95, 0.22, 0.95, x, FRAME.floorY + 0.11, z, matWoodDark);
      });
      // 上下横梁（沿 X）
      box('crossTop', FRAME.halfW * 2 + 0.5, 0.42, 0.42, 0, FRAME.topY, z, matWood);
      box('crossBase', FRAME.halfW * 2 + 0.5, 0.5, 0.5, 0, FRAME.baseY, z, matWoodDark);
    });

    // 两侧纵梁（沿 Z）
    [-FRAME.halfW, FRAME.halfW].forEach(function (x) {
      box('railTop', 0.42, 0.42, railLen, x, FRAME.topY, zc, matWood);
      box('railBase', 0.5, 0.5, railLen, x, FRAME.baseY, zc, matWoodDark);
    });

    // 后经轴 + 经纱卷装
    cylX('warpBeam', FRAME.beamR, FRAME.halfW * 2 + 1.6, 0, FRAME.beamY, FRAME.backZ, matWoodDark, 28);
    cylX('warpRoll', 0.88, model.warpCount * model.warpSpacing + 1.2, 0, FRAME.beamY + 0.05, FRAME.backZ, matWarpRoll, 32);
    // 前卷布辊
    cylX('clothRoll', FRAME.beamR, FRAME.halfW * 2 + 1.6, 0, FRAME.beamY, FRAME.frontZ, matSteel, 28);
    cylX('clothRollWood', 0.62, FRAME.halfW * 2 + 0.2, 0, FRAME.beamY, FRAME.frontZ, matWood, 28);

    // 前辊手摇曲柄（右侧）
    cylX('crankAxle', 0.09, 1.5, FRAME.halfW + 0.75, FRAME.beamY, FRAME.frontZ, matSteel, 12);
    box('crankArm', 0.12, 1.05, 0.12, FRAME.halfW + 1.35, FRAME.beamY + 0.5, FRAME.frontZ, matSteel);
    cylX('crankGrip', 0.09, 0.55, FRAME.halfW + 1.35, FRAME.beamY + 1.02, FRAME.frontZ, matWoodDark, 12);
  }

  /* ================= 筘（reed） ================= */
  let reed = null;
  function buildReed() {
    if (reed) { reed.getChildMeshes().forEach(function (m) { shadowGen.removeShadowCaster(m); m.dispose(); }); reed.dispose(); }
    reed = new B.TransformNode('reed', scene);
    const dx = model.warpSpacing;
    const x0 = model.warpX(0);
    const span = (model.warpCount - 1) * dx;

    // 钢筘齿：位于相邻经纱之间
    const dentCount = model.warpCount + 1;
    for (let k = 0; k < dentCount; k++) {
      const x = x0 - dx / 2 + k * dx;
      const dent = B.MeshBuilder.CreateBox('dent', { width: 0.018, height: 1.72, depth: 0.05 }, scene);
      dent.position.set(x, 0.02, 0);
      dent.material = matSteel;
      dent.parent = reed;
      shadowGen.addShadowCaster(dent);
    }
    const topRail = box('reedTop', span + 0.55, 0.15, 0.22, 0, 0.95, 0, matWood, reed);
    const sley = box('sley', span + 0.95, 0.22, 0.55, 0, -0.95, 0, matWoodDark, reed);
    [-1, 1].forEach(function (s) {
      box('reedEnd', 0.18, 2.05, 0.3, s * (span / 2 + 0.28), 0, 0, matWood, reed);
    });
    reed.position.set(0, 0, 0.4);
  }

  /* ================= 梭子 ================= */
  let shuttleRoot = null;
  function buildShuttle() {
    shuttleRoot = new B.TransformNode('shuttle', scene);
    shuttleRoot.setEnabled(false); // TransformNode 用 setEnabled 控制整组（含子网格）
    const body = B.MeshBuilder.CreateCylinder('shuttleBody', { height: 0.66, diameter: 0.24, tessellation: 18 }, scene);
    body.rotation.z = Math.PI / 2;
    body.material = matWood;
    body.parent = shuttleRoot;
    shadowGen.addShadowCaster(body);
    [-1, 1].forEach(function (s) {
      const tip = B.MeshBuilder.CreateSphere('shuttleTip', { diameter: 0.24, segments: 12 }, scene);
      tip.position.x = s * 0.33;
      tip.material = matWood;
      tip.parent = shuttleRoot;
      shadowGen.addShadowCaster(tip);
    });
    const bobbin = B.MeshBuilder.CreateCylinder('bobbin', { height: 0.34, diameter: 0.12, tessellation: 14 }, scene);
    bobbin.rotation.z = Math.PI / 2;
    bobbin.position.y = 0.09;
    bobbin.material = matWeft;
    bobbin.parent = shuttleRoot;
  }

  /* ================= 织物（纱线）重建 ================= */
  const fabricRoot = new B.TransformNode('fabricRoot', scene);

  function disposeFabric() {
    const kids = fabricRoot.getChildMeshes(false);
    kids.forEach(function (m) {
      shadowGen.removeShadowCaster(m);
      m.dispose();
    });
  }

  function makeYarnTube(name, ctrlPoints, mat, meta) {
    const pts = smoothPath(ctrlPoints);
    const mesh = B.MeshBuilder.CreateTube(name, {
      path: pts,
      radius: model.yarnRadius,
      tessellation: 7,
      cap: 3, // BABYLON.Mesh.CAP_ALL（枚举数值，不能传 boolean）
      updatable: false,
    }, scene);
    mesh.material = mat;
    mesh.parent = fabricRoot;
    mesh.metadata = meta;
    mesh.receiveShadow = true;
    shadowGen.addShadowCaster(mesh);
    return mesh;
  }

  /** 按当前所有已织纬的快照重建全部纱线；旧几何释放，快照数据不变 */
  function rebuildFabric() {
    disposeFabric();
    const NW = model.warpCount;

    // 经纱：沿 Z 从后轴 → 逐纬交织点（y 按该纬快照上下）→ 前辊
    for (let i = 0; i < NW; i++) {
      const xi = model.warpX(i);
      const ctrl = [new B.Vector3(xi, 0, FRAME.backZ + 0.1)];
      for (let p = 0; p < model.picks.length; p++) {
        const pk = model.picks[p];
        ctrl.push(new B.Vector3(xi, pk.row[i] ? pk.lift : -pk.lift, pk.z));
      }
      ctrl.push(new B.Vector3(xi, 0, FRAME.frontZ + 0.6));
      makeYarnTube('warp-' + i, ctrl, matWarp, { kind: 'yarn', yarn: 'warp', index: i });
    }

    // 纬纱：沿 X 穿过每根经纱，y 与经纱相反（简化上下叠压）
    for (let p = 0; p < model.picks.length; p++) {
      const pk = model.picks[p];
      const zExt = pk.z;
      const ctrl = [new B.Vector3(model.warpX(0) - model.warpSpacing * 0.9, 0, zExt)];
      for (let i = 0; i < NW; i++) {
        const overWarp = pk.row[i]; // 经在上？
        ctrl.push(new B.Vector3(model.warpX(i), overWarp ? -pk.lift : pk.lift, zExt));
      }
      ctrl.push(new B.Vector3(model.warpX(NW - 1) + model.warpSpacing * 0.9, 0, zExt));
      makeYarnTube('weft-' + p, ctrl, matWeft, { kind: 'yarn', yarn: 'weft', index: p });
    }
  }

  /* ================= 组织变化标记（3D 条 + HTML 标签） ================= */
  const markerRoot = new B.TransformNode('markerRoot', scene);

  function buildMarkers() {
    markerRoot.getChildMeshes().forEach(function (m) { m.dispose(); });
    labelsLayer.innerHTML = '';
    labelItems = [];
    pulseMats = [];

    const bounds = model.boundaries();
    const clothWidth = model.warpCount * model.warpSpacing + 1.1;
    bounds.forEach(function (b, idx) {
      const solid = b.kind === 'solid';
      const mat = solid ? matGold : matCyan;
      const strip = B.MeshBuilder.CreateBox('boundary-' + idx, {
        width: clothWidth, height: 0.022, depth: solid ? 0.07 : 0.05,
      }, scene);
      strip.position.set(0, 0.24, b.z);
      strip.material = mat;
      strip.parent = markerRoot;
      strip.metadata = { kind: 'marker' };

      // 两端小旗柱
      [-1, 1].forEach(function (s) {
        const pole = B.MeshBuilder.CreateCylinder('bndPole', { height: 0.34, diameter: 0.03, tessellation: 8 }, scene);
        pole.position.set(s * clothWidth / 2, 0.42, b.z);
        pole.material = mat;
        pole.parent = markerRoot;
      });

      const el = document.createElement('div');
      el.className = 'marker-label ' + (solid ? 'solid' : 'pending');
      el.textContent = b.label;
      labelsLayer.appendChild(el);
      labelItems.push({ el: el, pos: new B.Vector3(0, 0.7, b.z) });
    });
    if (bounds.some(function (b) { return b.kind === 'pending'; })) pulseMats.push(matCyan);
  }

  function projectCss(pos) {
    // 本 Babylon 版本 Vector3.Project + 归一化 Viewport 返回的 y 已是“左上原点”的归一化坐标
    const p = B.Vector3.Project(
      pos, B.Matrix.Identity(),
      camera.getTransformationMatrix(),
      new B.Viewport(0, 0, 1, 1)
    );
    const rect = canvas.getBoundingClientRect();
    return { x: p.x * rect.width, y: p.y * rect.height, z: p.z };
  }

  function updateLabels() {
    const rect = canvas.getBoundingClientRect();
    for (let k = 0; k < labelItems.length; k++) {
      const it = labelItems[k];
      const s = projectCss(it.pos);
      if (!isFinite(s.x) || s.z > 1.2 || s.z < -0.2 || s.x < -180 || s.x > rect.width + 180 || s.y < -80 || s.y > rect.height + 80) {
        it.el.style.display = 'none';
        continue;
      }
      it.el.style.display = 'block';
      it.el.style.left = s.x + 'px';
      it.el.style.top = s.y + 'px';
    }
  }

  /* ================= 选中交织点 ================= */
  const ring = B.MeshBuilder.CreateTorus('selRing', { diameter: 0.46, thickness: 0.04, tessellation: 28 }, scene);
  ring.rotation.x = Math.PI / 2;
  ring.material = matRing;
  ring.isVisible = false;
  ring.metadata = { kind: 'selection' };

  function showSelection(info) {
    if (!info) return;
    selected = info;
    ring.isVisible = true;
    ring.position.set(info.x, 0.02, info.z);
    $('detail').hidden = false;
    $('d-title').textContent = '交织点 · 第 ' + (info.pickIndex + 1) + ' 梭';
    $('d-pick').textContent = '第 ' + (info.pickIndex + 1) + ' 纬（第 ' + (info.pickIndex + 1) + ' 梭打入）';
    $('d-warp').textContent = '第 ' + (info.warpIndex + 1) + ' 根 · x=' + info.x.toFixed(2);
    const rel = $('d-rel');
    if (info.warpOver) {
      rel.innerHTML = '<span class="rel warp">经纱在上 · 经组织点</span>';
    } else {
      rel.innerHTML = '<span class="rel weft">纬纱在上 · 纬组织点</span>';
    }
    $('d-cycle').textContent = info.pick.cycleName + '（' + info.pick.rows + '×' + info.pick.cols + '）';
    $('d-pos').textContent = '循环第 ' + (info.cycleRowInRepeat + 1) + ' 行 / 第 ' + (info.cycleColInRepeat + 1) + ' 列';
    $('d-force').textContent = Math.round(info.pick.force * 100) + '% · 纬距 ' + info.pick.pitch.toFixed(2) + ' cm';
    drawMini(info);
  }
  function hideSelection() {
    selected = null;
    ring.isVisible = false;
    $('detail').hidden = true;
  }

  function drawMini(info) {
    const cv = $('d-mini');
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const pk = info.pick;

    // 左上：该纬所属组织循环矩阵（格子大小随循环阶数自适应）
    const cs = Math.max(8, Math.min(15, Math.floor((W - 24) / pk.cols), Math.floor(62 / pk.rows)));
    const ox = 12, oy = 10;
    for (let r = 0; r < pk.rows; r++) {
      for (let c = 0; c < pk.cols; c++) {
        const v = pk.cycleMatrix[r][c];
        ctx.fillStyle = v ? '#ece2c8' : '#3f6fe0';
        ctx.fillRect(ox + c * cs, oy + r * cs, cs - 2, cs - 2);
        if (r === info.cycleRowInRepeat && c === info.cycleColInRepeat) {
          ctx.strokeStyle = '#ffd43b';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + c * cs + 1, oy + r * cs + 1, cs - 4, cs - 4);
        }
      }
    }
    ctx.fillStyle = '#8fa0b6';
    ctx.font = '10px "Microsoft YaHei", sans-serif';
    ctx.fillText('组织循环（金框=该点）', ox, oy + pk.rows * cs + 12);

    // 下方：该纬整行快照
    const sy = 108, sh = 20, rx = 12, rw = W - 24;
    const n = pk.row.length;
    const cw = rw / n;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = pk.row[i] ? '#ece2c8' : '#3f6fe0';
      ctx.fillRect(rx + i * cw, sy, Math.max(1, cw - 0.6), sh);
      if (i === info.warpIndex) {
        ctx.strokeStyle = '#ffd43b';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx + i * cw + 0.5, sy + 0.5, Math.max(2, cw - 1.6), sh - 1);
      }
    }
    ctx.fillStyle = '#8fa0b6';
    ctx.fillText('第 ' + (info.pickIndex + 1) + ' 纬整行（' + n + ' 根经纱，金框=当前点）', rx, sy - 7);
  }

  /* ================= 打纬动画 ================= */
  function finishBeat() {
    if (!beat) return;
    if (beat.weftMesh) beat.weftMesh.position.z = 0;
    if (reed) reed.position.z = beat.pick.z + 0.12;
    if (shuttleRoot) shuttleRoot.setEnabled(false);
    beat = null;
  }

  function startBeat(pick, weftMesh) {
    beat = { t0: performance.now(), dur: BEAT_MS, pick: pick, weftMesh: weftMesh };
    if (shuttleRoot) {
      shuttleRoot.setEnabled(true);
      shuttleRoot.position.set(-FRAME.halfW - 1.4, 0.24, pick.z + 1.05);
    }
  }

  function updateBeat(now) {
    if (!beat) {
      // 筘轻缓跟随当前织口
      const last = model.picks[model.picks.length - 1];
      const targetZ = last ? last.z + 0.22 : 0.5;
      if (reed) {
        reed.position.z += (targetZ - reed.position.z) * 0.12;
        reed.rotation.x *= 0.88;
      }
      if (shuttleRoot && shuttleRoot.isEnabled()) shuttleRoot.setEnabled(false);
      return;
    }
    const t = clamp((now - beat.t0) / beat.dur, 0, 1);
    const e = easeOutCubic(clamp(t / 0.72, 0, 1));
    const er = easeOutCubic(clamp((t - 0.06) / 0.72, 0, 1));

    if (beat.weftMesh) beat.weftMesh.position.z = 1.18 * (1 - e);
    if (reed) {
      reed.position.z = beat.pick.z + (1.38 - 1.26 * er);
      reed.rotation.x = 0.10 * (1 - er);
    }
    if (shuttleRoot) {
      if (t < 0.52) {
        shuttleRoot.setEnabled(true);
        const st = t / 0.52;
        shuttleRoot.position.set(
          -FRAME.halfW - 1.4 + st * (2 * FRAME.halfW + 2.8),
          0.24,
          beat.pick.z + 1.05
        );
      } else {
        shuttleRoot.setEnabled(false);
      }
    }
    if (t >= 1) finishBeat();
  }

  /* ================= 相机自动取景 ================= */
  function frameCloth(instant) {
    const L = model.wovenLength;
    const toZ = -L / 2 - 0.3; // 取景中心始终在已织布段中点
    const r1 = clamp(12 + L * 0.85, 15.5, 40);
    const to = new B.Vector3(0, 0.15, toZ);
    if (instant) {
      camera.target.copyFrom(to);
      camera.radius = r1;
      camTween = null;
    } else {
      camTween = { t0: performance.now(), dur: 720, from: camera.target.clone(), to: to, r0: camera.radius, r1: r1 };
    }
  }
  function updateCamTween(now) {
    if (!camTween) return;
    const t = clamp((now - camTween.t0) / camTween.dur, 0, 1);
    const e = easeOutCubic(t);
    B.Vector3.LerpToRef(camTween.from, camTween.to, e, camera.target);
    camera.radius = camTween.r0 + (camTween.r1 - camTween.r0) * e;
    if (t >= 1) camTween = null;
  }

  /** 恢复教学默认机位：正前方（-Z）俯看，X 横铺、Z 纵长 */
  function resetView() {
    camTween = null;
    camera.alpha = -Math.PI / 2;
    camera.beta = 0.62;
    frameCloth(true);
  }

  /* ================= UI 同步 ================= */
  const btnStep = $('btn-step'), btnRun = $('btn-run'), btnUndo = $('btn-undo'), btnReset = $('btn-reset');

  function syncReadouts() {
    const n = model.pickCount;
    $('read-pick').textContent = String(n);
    $('read-pick-sub').textContent = '第 ' + n + ' 纬 / ' + n + ' 梭';
    $('read-length').textContent = model.wovenLength.toFixed(2);
    $('read-points').textContent = model.intersectionCount.toLocaleString('en-US');
    $('read-warps').textContent = String(model.warpCount);
    $('read-wd').textContent = String(model.warpDensity);
    $('read-pd').textContent = String(model.weftDensity);
    $('force-val').textContent = Math.round(model.beatForce * 100) + '%';
    $('force-gap').textContent = '纬距 ' + model.currentPitch.toFixed(2) + ' cm';
    $('compact-bar').style.width = Math.round(model.beatForce * 100) + '%';
    btnStep.disabled = n >= model.maxPicks;
  }

  function renderCycleEditor() {
    const host = $('cycle-editor');
    host.style.gridTemplateColumns = 'repeat(' + model.cycle.cols + ', 26px)';
    host.innerHTML = '';
    for (let r = 0; r < model.cycle.rows; r++) {
      for (let c = 0; c < model.cycle.cols; c++) {
        const b = document.createElement('button');
        b.className = 'cell ' + (model.cycle.matrix[r][c] ? 'warp' : 'weft');
        b.title = '循环第 ' + (r + 1) + ' 行 / 第 ' + (c + 1) + ' 列：' + (model.cycle.matrix[r][c] ? '经在上' : '纬在上');
        b.setAttribute('aria-label', b.title);
        (function (rr, cc) {
          b.addEventListener('click', function () {
            model.toggleCell(rr, cc);
            afterCycleChange();
          });
        })(r, c);
        host.appendChild(b);
      }
    }
  }

  function syncPresetButtons() {
    document.querySelectorAll('.preset').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.pattern === model.cycle.id);
    });
  }

  function syncChangeLog() {
    const ul = $('change-list');
    if (!model.changes.length) {
      ul.innerHTML = '<li class="empty">尚无变更 —— 当前为平纹起步布局</li>';
      return;
    }
    ul.innerHTML = model.changes.slice().reverse().map(function (ch) {
      return '<li>第 ' + (ch.atPick + 1) + ' 纬起：' + ch.from + ' → <b style="color:var(--gold)">' + ch.to + '</b></li>';
    }).join('');
  }

  function afterCycleChange() {
    renderCycleEditor();
    syncPresetButtons();
    syncReadouts();
    syncChangeLog();
    buildMarkers();
  }

  function syncAll() {
    syncReadouts();
    renderCycleEditor();
    syncPresetButtons();
    syncChangeLog();
  }

  /* ================= 织造动作 ================= */
  function stepOnce() {
    if (model.pickCount >= model.maxPicks) { setContinuous(false); return; }
    if (beat) finishBeat();
    const pick = model.addPick();
    if (!pick) return;
    rebuildFabric();
    let weftMesh = null;
    const kids = fabricRoot.getChildMeshes(false);
    for (let k = 0; k < kids.length; k++) {
      const md = kids[k].metadata;
      if (md && md.kind === 'yarn' && md.yarn === 'weft' && md.index === pick.index) { weftMesh = kids[k]; break; }
    }
    startBeat(pick, weftMesh);
    buildMarkers();
    syncReadouts();
    syncChangeLog();
    frameCloth(false);
    if (model.pickCount >= model.maxPicks) setContinuous(false);
  }

  function undoStep() {
    setContinuous(false);
    if (beat) finishBeat();
    const removed = model.undoPick();
    if (!removed) return;
    if (selected && selected.pickIndex >= model.pickCount) hideSelection();
    rebuildFabric();
    buildMarkers();
    syncReadouts();
    syncChangeLog();
    frameCloth(false);
  }

  function resetDemo() {
    setContinuous(false);
    if (beat) finishBeat();
    hideSelection();
    model.resetToPlain(SEED_PLAIN);
    buildReed();
    rebuildFabric();
    buildMarkers();
    syncAll();
    frameCloth(true);
  }

  let speedInterval = 820;
  function speedToInterval(v) { return Math.round(1400 - (v / 100) * 1080); } // 1400ms .. 320ms
  function speedLabel(v) { return v < 34 ? '慢' : v < 67 ? '中' : '快'; }

  async function runLoop(token) {
    while (continuous && token === runToken) {
      stepOnce();
      if (!continuous || token !== runToken) break;
      await sleep(speedInterval);
    }
  }
  function setContinuous(on) {
    continuous = !!on;
    runToken++;
    if (continuous) {
      btnRun.textContent = '暂停织造';
      btnRun.classList.add('running');
      runLoop(runToken);
    } else {
      btnRun.textContent = '连续织造';
      btnRun.classList.remove('running');
    }
  }

  /* ================= 交互：点击交织点 ================= */
  let downPos = null;
  function pickYarn(e) {
    const rect = canvas.getBoundingClientRect();
    const pred = function (m) { return !!(m.metadata && m.metadata.kind === 'yarn' && m.isEnabled()); };
    return scene.pick(e.clientX - rect.left, e.clientY - rect.top, pred);
  }
  canvas.addEventListener('pointerdown', function (e) {
    downPos = { x: e.clientX, y: e.clientY };
    camTween = null; // 用户接管视角
  });
  canvas.addEventListener('pointerup', function (e) {
    if (!downPos) return;
    const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (moved > 6) return; // 拖拽旋转，不做选取
    const pk = pickYarn(e);
    if (pk && pk.hit && pk.pickedPoint) {
      const info = model.hitTest(pk.pickedPoint.x, pk.pickedPoint.z);
      if (info) showSelection(info);
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (e.buttons) { canvas.style.cursor = 'grabbing'; return; }
    const pk = pickYarn(e);
    canvas.style.cursor = pk && pk.hit ? 'pointer' : 'grab';
  });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  $('detail-close').addEventListener('click', hideSelection);
  $('hint-close').addEventListener('click', function () { $('hint-card').style.display = 'none'; });
  $('btn-view-reset').addEventListener('click', resetView);

  btnStep.addEventListener('click', function () { stepOnce(); });
  btnRun.addEventListener('click', function () { setContinuous(!continuous); });
  btnUndo.addEventListener('click', undoStep);
  btnReset.addEventListener('click', resetDemo);

  document.querySelectorAll('.preset').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (model.selectPreset(btn.dataset.pattern)) afterCycleChange();
    });
  });

  $('force').addEventListener('input', function (e) {
    model.beatForce = parseInt(e.target.value, 10) / 100;
    syncReadouts();
  });
  $('speed').addEventListener('input', function (e) {
    const v = parseInt(e.target.value, 10);
    speedInterval = speedToInterval(v);
    $('speed-val').textContent = speedLabel(v) + '（' + speedInterval + 'ms/纬）';
  });
  $('speed-val').textContent = speedLabel(parseInt($('speed').value, 10)) + '（' + speedInterval + 'ms/纬）';

  function applyDensity() {
    model.warpDensity = parseInt($('wd').value, 10);
    model.weftDensity = parseInt($('pd').value, 10);
    $('wd-val').textContent = String(model.warpDensity);
    $('pd-val').textContent = String(model.weftDensity);
    resetDemo(); // 间距体系改变，按新密度重新起织（恢复平纹起步）
  }
  $('wd').addEventListener('change', applyDensity);
  $('pd').addEventListener('change', applyDensity);
  $('wd').addEventListener('input', function (e) { $('wd-val').textContent = e.target.value; });
  $('pd').addEventListener('input', function (e) { $('pd-val').textContent = e.target.value; });

  window.addEventListener('resize', function () { engine.resize(); });

  /* ================= 渲染循环 ================= */
  engine.runRenderLoop(function () {
    const now = performance.now();
    updateBeat(now);
    updateCamTween(now);
    if (matCyan) matCyan.alpha = 0.5 + 0.18 * (0.5 + 0.5 * Math.sin(now / 260));
    scene.render();
    updateLabels();
  });

  /* ================= 初始化（支持 URL 参数供验证/演示） ================= */
  function init() {
    buildFrame();
    buildReed();
    buildShuttle();

    const seed = clamp(parseInt(urlParams.get('seed') != null ? urlParams.get('seed') : String(SEED_PLAIN), 10) || 0, 0, model.maxPicks);
    if (seed > 0) model.resetToPlain(seed);

    const pat = urlParams.get('pattern');
    if (pat) model.selectPreset(pat);

    const extra = clamp(parseInt(urlParams.get('steps') || '0', 10) || 0, 0, model.maxPicks);
    for (let k = 0; k < extra; k++) model.addPick();

    rebuildFabric();
    buildMarkers();
    syncAll();
    frameCloth(true);

    // 相机参数 URL 覆盖（用于取景调试/自动化）
    const ca = parseFloat(urlParams.get('a'));
    const cb = parseFloat(urlParams.get('b'));
    const cr = parseFloat(urlParams.get('r'));
    if (isFinite(ca)) camera.alpha = ca;
    if (isFinite(cb)) camera.beta = cb;
    if (isFinite(cr)) camera.radius = cr;

    const sel = urlParams.get('select');
    if (sel) {
      const parts = sel.split(',').map(function (s) { return parseInt(s, 10); });
      const p = clamp(parts[0] || 0, 0, model.pickCount - 1);
      const i = clamp(parts[1] || 0, 0, model.warpCount - 1);
      if (model.pickCount > 0) showSelection(model.crossing(p, i));
    }

    $('loading').style.display = 'none';

    // 测试/自动化钩子
    window.__loom = {
      model: model,
      scene: scene,
      camera: camera,
      stepOnce: stepOnce,
      undoStep: undoStep,
      resetDemo: resetDemo,
      setContinuous: setContinuous,
      selectPattern: function (id) { model.selectPreset(id); afterCycleChange(); },
      selectCrossing: function (p, i) { showSelection(model.crossing(p, i)); },
      projectCrossing: function (p, i) {
        const info = model.crossing(p, i);
        return projectCss(new B.Vector3(info.x, 0.15, info.z));
      },
      state: function () {
        return {
          picks: model.pickCount,
          length: model.wovenLength,
          points: model.intersectionCount,
          warps: model.warpCount,
          cycle: model.cycle.name,
          changes: model.changes.length,
          detailOpen: !$('detail').hidden,
        };
      },
    };
    document.title = '小样织机 · 织造过程模拟（Babylon.js）';
  }

  try { init(); } catch (err) {
    showFatal(err && err.stack ? err.stack : String(err));
  }
})();
