/* ============================================================
 * 钟表游丝卷绕仿真  (Paper.js 0.12.17)
 *
 * 几何模型
 *  - 阿基米德螺线: r(θ) = r0 + b·θ,  b = p / 2π
 *  - 螺距由卷绕速度 v(圈/秒) 与丝径 d(模型单位 u) 共同决定:
 *      K(v) = clamp(1.30 + 0.42 / v, 1.30, 3.10)
 *      p = d · K(v)   (恒有 p >= 1.30 d, 相邻圈丝体不重叠)
 *  - 直丝段是螺线当前端点 P(θ) 处的解析切线射线, 起点严格为 P,
 *    切线方向由 P'(θ) = (b cosθ - r sinθ, b sinθ + r cosθ) 归一化,
 *    再经统一的旋转(-β, β=atan2(r0,b))+等比缩放映射到屏幕,
 *    因此接合点/方向精确, 无间隙、无跳变。
 *  - 弧长使用解析积分(与数值积分相对误差 < 1e-7):
 *      L(θ) = (r√(r²+b²) - r0√(r0²+b²)) / (2b)
 *             + (b/2)·(asinh(r/b) - asinh(r0/b))
 * ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var canvas = $('paper');
  var stage = $('stage');
  var tip = $('tip');

  var el = {
    play: $('btnPlay'), reset: $('btnReset'), preset: $('btnPreset'),
    rngSpeed: $('rngSpeed'), rngDiam: $('rngDiam'), rngTurns: $('rngTurns'),
    speedVal: $('speedVal'), diamVal: $('diamVal'), turnsVal: $('turnsVal'),
    chip: $('statusChip'), statusText: $('statusText'), chipSub: $('chipSub'),
    progressFill: $('progressFill'), progressTurns: $('progressTurns'),
    progressMax: $('progressMax'), progressPct: $('progressPct'),
    stTurn: $('stTurn'), stTurnMax: $('stTurnMax'), stTheta: $('stTheta'),
    stRadius: $('stRadius'), stPitch: $('stPitch'), stArc: $('stArc'), stRemain: $('stRemain'),
    selEmpty: $('selEmpty'), selBody: $('selBody'),
    selBadge: $('selBadge'), selTitle: $('selTitle'), selTag: $('selTag'),
    selR0: $('selR0'), selR1: $('selR1'), selRm: $('selRm'),
    selDL: $('selDL'), selCum: $('selCum'), selP: $('selP')
  };

  var SPEED_MIN = 0.12, SPEED_MAX = 1.60;
  var D_MIN = 5, D_MAX = 16;
  var N_MIN = 4, N_MAX = 12;
  var PRESET = { speed: 0.30, d: 9, N: 8 };

  /* 全部仿真状态。θ 为螺线参数角(rad); 进度 = θ / 2π = 已卷圈数(含小数)。 */
  var state = {
    speed: PRESET.speed,
    d: PRESET.d,
    N: PRESET.N,
    theta: 0,
    running: false,
    finished: false,
    selected: 0,   // 选中圈号 1..N, 0 = 未选
    hover: 0
  };

  /* ---------------- 几何 ---------------- */

  function pitchFactor(w) {
    return Math.min(3.10, Math.max(1.30, 1.30 + 0.42 / w));
  }

  function geom() {
    var d = state.d, w = state.speed, N = state.N;
    var K = pitchFactor(w);
    var p = d * K;
    var b = p / (2 * Math.PI);
    var ra = d * 0.8;            // 内桩(夹头)半径
    var r0 = ra + d * 0.5;       // 螺线中心丝起点半径: 夹头表面 + 半个丝径
    var thN = 2 * Math.PI * N;
    return { d: d, w: w, N: N, K: K, p: p, b: b, ra: ra, r0: r0, thN: thN, rMax: r0 + N * p };
  }

  function asinh(x) { return Math.log(x + Math.sqrt(x * x + 1)); }

  /* 螺线 θ∈[0,th] 的精确弧长 */
  function arcLength(g, th) {
    if (th <= 0) return 0;
    var r = g.r0 + g.b * th;
    return ((r * Math.sqrt(r * r + g.b * g.b) - g.r0 * Math.sqrt(g.r0 * g.r0 + g.b * g.b)) / (2 * g.b)
      + (g.b / 2) * (asinh(r / g.b) - asinh(g.r0 / g.b)));
  }

  function turnRadii(g, k) {
    return { r0: g.r0 + (k - 1) * g.p, r1: g.r0 + k * g.p, rm: g.r0 + (k - 0.5) * g.p };
  }
  function turnArc(g, k) {
    return arcLength(g, 2 * Math.PI * k) - arcLength(g, 2 * Math.PI * (k - 1));
  }

  /* ---------------- 屏幕映射(设计单位 u -> Paper 像素) ---------------- */
  var view = { W: 1, H: 1, fit: 1, cx: 0, cy: 0, beta: 0, cb: 1, sb: 0, tailCap: 260 };

  function computeLayout() {
    /* clientWidth/Height 为内容盒(不含 1px 边框), 与绝对定位画布的 CSS 尺寸一致 */
    view.W = Math.max(260, stage.clientWidth || stage.getBoundingClientRect().width);
    view.H = Math.max(300, stage.clientHeight || stage.getBoundingClientRect().height);
    paper.view.setViewSize(new paper.Size(view.W, view.H));

    var g = geom();
    var pad = 26;
    var fitH = (view.H / 2 - pad) / g.rMax;
    var fitW = (view.W / 2 - pad) / g.rMax;
    view.fit = Math.min(fitH, fitW, 2.4);
    if (!(view.fit > 0.05)) view.fit = 0.5;
    view.cx = view.W / 2;
    view.cy = view.H / 2 + 4;

    /* 旋转 -β 使 θ=0 处的螺线切向恰好指向屏幕正东(初始直丝水平) */
    view.beta = Math.atan2(g.r0, g.b);
    view.cb = Math.cos(view.beta);
    view.sb = Math.sin(view.beta);

    var p0 = mapPoint(g, 0);
    view.tailCap = Math.max(110, Math.min(view.W * 0.42, 300, view.W - p0.x - 18));
  }

  /* 螺线参数点 -> 屏幕 Point */
  function mapPoint(g, th) {
    var r = g.r0 + g.b * th;
    var x = r * Math.cos(th), y = r * Math.sin(th);
    var xr = x * view.cb + y * view.sb;
    var yr = -x * view.sb + y * view.cb;
    return new paper.Point(view.cx + view.fit * xr, view.cy + view.fit * yr);
  }

  /* θ 处沿卷绕方向(θ 增大)的单位切向量(屏幕坐标; 旋转+等比缩放保持方向) */
  function mapTangent(g, th) {
    var r = g.r0 + g.b * th;
    var tx = g.b * Math.cos(th) - r * Math.sin(th);
    var ty = g.b * Math.sin(th) + r * Math.cos(th);
    var l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    var X = tx * view.cb + ty * view.sb;
    var Y = -tx * view.sb + ty * view.cb;
    return new paper.Point(X, Y);
  }

  function badgeRadius(g) { return Math.max(7.5, g.d * view.fit * 0.60); }

  /* ---------------- Paper 场景 ---------------- */
  paper.setup(canvas);

  var gGuide = new paper.Group();
  var gCollet = new paper.Group();
  var gWire = new paper.Group();
  var gSel = new paper.Group();
  var gMarks = new paper.Group();

  /* 合金丝: 阴影/描边底/高光 三条同几何路径叠加, 形成金属丝质感 */
  var wireShadow = new paper.Path({
    strokeColor: new paper.Color(0.02, 0.04, 0.09, 0.55),
    strokeWidth: 12, strokeCap: 'round', strokeJoin: 'round',
    shadowColor: new paper.Color(0, 0, 0, 0.5), shadowBlur: 12,
    shadowOffset: new paper.Point(0, 4)
  });
  var wireBase = new paper.Path({
    strokeColor: '#c7d1e4',
    strokeWidth: 10, strokeCap: 'round', strokeJoin: 'round'
  });
  var wireHi = new paper.Path({
    strokeColor: new paper.Color(1, 1, 1, 0.40),
    strokeWidth: 3, strokeCap: 'round', strokeJoin: 'round'
  });
  gWire.addChild(wireShadow);
  gWire.addChild(wireBase);
  gWire.addChild(wireHi);

  var markers = [];
  var selArc = null, selDot = null, selLabel = null;

  /* 用点集同步一条 Path: 复用已有 Segment, 数量变化时增量增删, 避免每帧重建 */
  function syncPath(path, pts) {
    var segs = path.segments;
    for (var i = 0; i < pts.length; i++) {
      if (i < segs.length) segs[i].point = pts[i];
      else path.add(new paper.Segment(pts[i]));
    }
    while (path.segments.length > pts.length) {
      path.segments[path.segments.length - 1].remove();
    }
  }

  function rebuildGuide() {
    gGuide.removeChildren();
    var g = geom();
    var n = Math.ceil(g.thN / 0.025);
    var pts = [];
    for (var i = 0; i <= n; i++) pts.push(mapPoint(g, g.thN * i / n));
    gGuide.addChild(new paper.Path({
      segments: pts,
      strokeColor: new paper.Color(0.45, 0.58, 0.82, 0.38),
      strokeWidth: 1.3, dashArray: [5, 7], strokeCap: 'round'
    }));
  }

  function rebuildCollet() {
    gCollet.removeChildren();
    var g = geom();
    var R = g.ra * view.fit;
    var cx = view.cx, cy = view.cy;
    gCollet.addChild(new paper.Path.Circle({
      center: [cx, cy], radius: R + 2.5,
      fillColor: new paper.Color('#c9a25c'), strokeColor: '#6e521f', strokeWidth: 1.4,
      shadowColor: new paper.Color(0, 0, 0, 0.5), shadowBlur: 9, shadowOffset: new paper.Point(0, 3)
    }));
    gCollet.addChild(new paper.Path.Circle({
      center: [cx, cy], radius: R * 0.62,
      fillColor: new paper.Color('#8a6a2f'), strokeColor: new paper.Color('#e8c47c'), strokeWidth: 1
    }));
    gCollet.addChild(new paper.Path.Circle({
      center: [cx, cy], radius: Math.max(2.2, R * 0.22), fillColor: '#3a2c10'
    }));
    gCollet.addChild(new paper.Path({
      segments: [new paper.Point(cx - R * 0.45, cy), new paper.Point(cx + R * 0.45, cy)],
      strokeColor: '#2e2408', strokeWidth: Math.max(1.6, R * 0.16), strokeCap: 'round'
    }));
  }

  function rebuildMarkers() {
    gMarks.removeChildren();
    markers = [];
    var g = geom();
    var r = badgeRadius(g);
    var fs = Math.max(9, r * 1.02);
    for (var k = 1; k <= state.N; k++) {
      var tm = 2 * Math.PI * (k - 0.5);
      var pt = mapPoint(g, tm);
      var c = new paper.Path.Circle({
        center: pt, radius: r,
        fillColor: new paper.Color(0.05, 0.09, 0.18, 0.92),
        strokeColor: new paper.Color(0.94, 0.71, 0.27, 0.9), strokeWidth: 1.6
      });
      var t = new paper.PointText({
        point: new paper.Point(pt.x, pt.y + r * 0.36),
        content: String(k),
        fontFamily: '"Segoe UI", system-ui, sans-serif',
        fontSize: fs, fontWeight: '700',
        fillColor: new paper.Color('#ffd98a'), justification: 'center'
      });
      gMarks.addChild(c);
      gMarks.addChild(t);
      markers.push({ k: k, c: c, t: t });
    }
    styleMarkers();
  }

  function styleMarkers() {
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i];
      var on = m.k === state.selected;
      m.c.fillColor = on ? new paper.Color('#f2b544') : new paper.Color(0.05, 0.09, 0.18, 0.92);
      m.c.strokeColor = on ? new paper.Color('#ffe9bd') : new paper.Color(0.94, 0.71, 0.27, 0.9);
      m.t.fillColor = on ? new paper.Color('#261b04') : new paper.Color('#ffd98a');
    }
  }

  function rebuildSelection() {
    gSel.removeChildren();
    selArc = null; selDot = null; selLabel = null;
    var k = state.selected;
    updateSelPanel();
    styleMarkers();
    if (!k) return;

    var g = geom();
    var a = 2 * Math.PI * (k - 1), b = 2 * Math.PI * k;
    var steps = Math.max(28, Math.round((b - a) / 0.02));
    var pts = [];
    for (var i = 0; i <= steps; i++) pts.push(mapPoint(g, a + (b - a) * i / steps));

    selArc = new paper.Path({
      segments: pts,
      strokeColor: new paper.Color(1, 0.72, 0.30, 0.95),
      strokeWidth: Math.max(5, g.d * view.fit + 5),
      strokeCap: 'round', strokeJoin: 'round',
      shadowColor: new paper.Color(1, 0.62, 0.18, 0.55), shadowBlur: 16
    });
    gSel.addChild(selArc);

    var tm = 2 * Math.PI * (k - 0.5);
    var mid = mapPoint(g, tm);
    selDot = new paper.Path.Circle({
      center: mid, radius: Math.max(5, g.d * view.fit * 0.5),
      fillColor: '#ffe3b0', strokeColor: '#8a5e16', strokeWidth: 1.5
    });
    gSel.addChild(selDot);

    /* 标签沿该圈中点的径向(旋转后)外移, 避免压住丝体 */
    var rx = Math.cos(tm) * view.cb + Math.sin(tm) * view.sb;
    var ry = -Math.cos(tm) * view.sb + Math.sin(tm) * view.cb;
    var rb = badgeRadius(g);
    var rm = turnRadii(g, k).rm;
    selLabel = new paper.PointText({
      point: new paper.Point(mid.x + rx * (rb + 22), mid.y + ry * (rb + 22)),
      content: '第 ' + k + ' 圈 · r̄ ' + rm.toFixed(1) + ' u',
      fontFamily: '"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
      fontSize: Math.max(11, 12.5 * Math.min(1.45, view.fit)),
      fillColor: new paper.Color('#ffd98a'), justification: 'center',
      shadowColor: new paper.Color(0, 0, 0, 0.85), shadowBlur: 5
    });
    gSel.addChild(selLabel);
  }

  /* 每帧: 一条连续丝线 = 直丝段(A→P) + 已卷螺线(P→θ=0) */
  function updateWire() {
    var g = geom();
    var sw = Math.max(3.5, g.d * view.fit);
    wireBase.strokeWidth = sw;
    wireShadow.strokeWidth = sw + 3.5;
    wireHi.strokeWidth = Math.max(1.4, sw * 0.30);

    var th = state.theta;
    var P = mapPoint(g, th);
    var T = mapTangent(g, th);
    var u = g.thN > 0 ? th / g.thN : 0;
    var L = view.tailCap * (1 - u);   /* 直丝供料段随卷绕连续缩短, 到圈数归零 */
    var A = new paper.Point(P.x + T.x * L, P.y + T.y * L);

    var pts = [A, P];
    var n = Math.max(0, Math.ceil(th / 0.028));
    for (var i = 1; i <= n; i++) {
      pts.push(mapPoint(g, th * (1 - i / n)));
    }
    syncPath(wireShadow, pts);
    syncPath(wireBase, pts);
    syncPath(wireHi, pts);
  }

  /* ---------------- 命中检测: 解析最近 θ -> 圈号 ---------------- */
  function nearestTurn(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var sx = clientX - rect.left, sy = clientY - rect.top;
    var g = geom();

    var bestTh = 0, bestD = Infinity;
    var NS = 1100;
    for (var i = 0; i <= NS; i++) {
      var th = g.thN * i / NS;
      var p = mapPoint(g, th);
      var dd = (p.x - sx) * (p.x - sx) + (p.y - sy) * (p.y - sy);
      if (dd < bestD) { bestD = dd; bestTh = th; }
    }
    /* 黄金分割局部求精 */
    var span = g.thN / NS;
    var lo = Math.max(0, bestTh - span), hi = Math.min(g.thN, bestTh + span);
    function d2(t) { var q = mapPoint(g, t); return (q.x - sx) * (q.x - sx) + (q.y - sy) * (q.y - sy); }
    for (var j = 0; j < 36; j++) {
      var m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
      if (d2(m1) < d2(m2)) hi = m2; else lo = m1;
    }
    var thf = (lo + hi) / 2;
    var pf = mapPoint(g, thf);
    var dist = Math.hypot(pf.x - sx, pf.y - sy);
    var threshold = Math.max(13, g.d * view.fit * 0.9 + 7);
    if (dist > threshold) return null;
    var k = Math.floor(thf / (2 * Math.PI)) + 1;
    k = Math.min(state.N, Math.max(1, k));
    return { k: k, th: thf, dist: dist, x: pf.x, y: pf.y };
  }

  function selectTurn(k) {
    state.selected = k || 0;
    rebuildSelection();
    paper.view.update();
  }

  function hideTip() { tip.classList.remove('show'); }

  canvas.addEventListener('click', function (e) {
    var hit = nearestTurn(e.clientX, e.clientY);
    selectTurn(hit ? hit.k : 0);
    hideTip();   /* 选中信息交由侧边栏与画布标签展示, 避免悬浮提示遮挡 */
  });

  canvas.addEventListener('mousemove', function (e) {
    var hit = nearestTurn(e.clientX, e.clientY);
    state.hover = hit ? hit.k : 0;
    canvas.style.cursor = hit ? 'pointer' : 'default';
    if (hit) {
      var g = geom();
      var rm = turnRadii(g, hit.k).rm;
      var dl = turnArc(g, hit.k);
      tip.innerHTML = '第 <b>' + hit.k + '</b> 圈 · r̄ ' + rm.toFixed(1) + ' u · ΔL ' + Math.round(dl) + ' u';
      var rect = stage.getBoundingClientRect();
      var x = e.clientX - rect.left + 15;
      var y = e.clientY - rect.top + 15;
      if (x + 190 > rect.width) x = e.clientX - rect.left - 190;
      if (y + 40 > rect.height) y = e.clientY - rect.top - 38;
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
      tip.classList.add('show');
    } else {
      tip.classList.remove('show');
    }
  });
  canvas.addEventListener('mouseleave', function () {
    tip.classList.remove('show');
    canvas.style.cursor = 'default';
  });

  /* ---------------- 侧边栏数据 ---------------- */
  function updateSelPanel() {
    var k = state.selected;
    if (!k) { el.selEmpty.hidden = false; el.selBody.hidden = true; return; }
    el.selEmpty.hidden = true;
    el.selBody.hidden = false;
    var g = geom();
    var rr = turnRadii(g, k);
    var dl = turnArc(g, k);
    var cum = arcLength(g, 2 * Math.PI * k);
    var degA = Math.round((2 * Math.PI * (k - 1)) * 180 / Math.PI);
    var degB = Math.round((2 * Math.PI * k) * 180 / Math.PI);
    el.selBadge.textContent = String(k);
    el.selTitle.textContent = '第 ' + k + ' 圈 / 共 ' + state.N + ' 圈';
    el.selTag.textContent = 'θ ∈ [' + degA + '°, ' + degB + '°]';
    el.selR0.textContent = rr.r0.toFixed(1) + ' u';
    el.selR1.textContent = rr.r1.toFixed(1) + ' u';
    el.selRm.textContent = rr.rm.toFixed(1) + ' u';
    el.selDL.textContent = Math.round(dl).toLocaleString('en-US') + ' u';
    el.selCum.textContent = Math.round(cum).toLocaleString('en-US') + ' u';
    el.selP.textContent = g.p.toFixed(1) + ' u';
  }

  function updateStats() {
    var g = geom();
    var turns = state.theta / (2 * Math.PI);
    var u = g.thN > 0 ? state.theta / g.thN : 0;
    var rCur = g.r0 + g.b * state.theta;
    var Lcur = arcLength(g, state.theta);
    var Ltot = arcLength(g, g.thN);

    el.stTurn.textContent = turns.toFixed(2);
    el.stTurnMax.textContent = '/ ' + state.N + ' 圈';
    el.stTheta.textContent = (state.theta * 180 / Math.PI).toFixed(1);
    el.stRadius.textContent = rCur.toFixed(1);
    el.stPitch.textContent = g.p.toFixed(1);
    el.stArc.textContent = Math.round(Lcur).toLocaleString('en-US');
    el.stRemain.textContent = Math.max(0, Math.round(Ltot - Lcur)).toLocaleString('en-US');

    el.progressFill.style.width = (u * 100).toFixed(2) + '%';
    el.progressTurns.textContent = turns.toFixed(2);
    el.progressMax.textContent = String(state.N);
    el.progressPct.textContent = Math.round(u * 100) + '%';
  }

  function updateButtons() {
    var g = geom();
    var done = state.finished || state.theta >= g.thN - 1e-9;
    if (done) {
      el.play.textContent = '↻ 重新卷绕';
      el.chip.className = 'chip done';
      el.statusText.textContent = '卷绕完成';
      el.chipSub.textContent = state.N + ' 圈已自动停止';
    } else if (state.running) {
      el.play.textContent = '⏸ 暂停';
      el.chip.className = 'chip running';
      el.statusText.textContent = '卷绕中';
      el.chipSub.textContent = 'v = ' + state.speed.toFixed(2) + ' 圈/秒 · p = ' + geom().p.toFixed(1) + ' u';
    } else if (state.theta > 1e-6) {
      el.play.textContent = '▶ 继续卷绕';
      el.chip.className = 'chip paused';
      el.statusText.textContent = '已暂停';
      el.chipSub.textContent = '已卷 ' + (state.theta / (2 * Math.PI)).toFixed(2) + ' 圈';
    } else {
      el.play.textContent = '▶ 开始卷绕';
      el.chip.className = 'chip';
      el.statusText.textContent = '待开始';
      el.chipSub.textContent = '直丝已就位';
    }
  }

  function syncOutputs() {
    el.speedVal.textContent = state.speed.toFixed(2) + ' 圈/秒';
    el.diamVal.textContent = state.d.toFixed(1) + ' u';
    el.turnsVal.textContent = state.N + ' 圈';
    el.rngSpeed.value = String(state.speed);
    el.rngDiam.value = String(state.d);
    el.rngTurns.value = String(state.N);
  }

  /* 参数变化(滑块): 几何全部连续重算; θ 保持, 已卷部分按新公式即时重建 */
  function onParamsChanged() {
    hideTip();
    var g = geom();
    if (state.theta > g.thN) { state.theta = g.thN; state.finished = true; state.running = false; }
    if (state.selected > state.N) state.selected = 0;
    computeLayout();
    rebuildGuide();
    rebuildCollet();
    rebuildMarkers();
    rebuildSelection();
    updateSelPanel();
    updateButtons();
    updateStats();
  }

  el.rngSpeed.addEventListener('input', function () {
    state.speed = parseFloat(el.rngSpeed.value);
    syncOutputs();
    onParamsChanged();
  });
  el.rngDiam.addEventListener('input', function () {
    state.d = parseFloat(el.rngDiam.value);
    syncOutputs();
    onParamsChanged();
  });
  el.rngTurns.addEventListener('input', function () {
    state.N = parseInt(el.rngTurns.value, 10);
    syncOutputs();
    onParamsChanged();
  });

  el.play.addEventListener('click', function () {
    var g = geom();
    if (state.finished || state.theta >= g.thN - 1e-9) {
      state.theta = 0; state.finished = false; state.running = true;
      if (state.selected > state.N) state.selected = 0;
      rebuildSelection();
    } else {
      state.running = !state.running;
    }
    updateButtons();
  });

  el.reset.addEventListener('click', function () {
    state.theta = 0; state.running = false; state.finished = false;
    hideTip();
    updateButtons(); updateStats();
  });

  el.preset.addEventListener('click', function () {
    state.speed = PRESET.speed; state.d = PRESET.d; state.N = PRESET.N;
    state.theta = 0; state.running = false; state.finished = false; state.selected = 0;
    hideTip();
    syncOutputs();
    computeLayout();
    rebuildGuide(); rebuildCollet(); rebuildMarkers(); rebuildSelection();
    updateSelPanel(); updateButtons(); updateStats();
  });

  /* 键盘: 空格 开始/暂停, R 重置 */
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA') return;
    if (e.code === 'Space') { e.preventDefault(); el.play.click(); }
    if (e.key === 'r' || e.key === 'R') { el.reset.click(); }
  });

  /* 响应式: 舞台尺寸变化 -> 重新布局并重建静态几何 */
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(function () {
      computeLayout();
      rebuildGuide(); rebuildCollet(); rebuildMarkers(); rebuildSelection();
    });
    ro.observe(stage);
  }
  window.addEventListener('resize', function () {
    computeLayout();
    rebuildGuide(); rebuildCollet(); rebuildMarkers(); rebuildSelection();
  });

  /* ---------------- 主循环 ---------------- */
  function advance(dt) {
    var g = geom();
    state.theta += dt * state.speed * 2 * Math.PI;
    if (state.theta >= g.thN) {
      state.theta = g.thN;
      state.running = false;
      state.finished = true;
      updateButtons();
    }
  }

  var lastT = performance.now();
  function loop(now) {
    var dt = (now - lastT) / 1000;
    lastT = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;   /* 切后台/卡顿后不跳变 */
    if (state.running) advance(dt);
    updateWire();
    updateStats();
    paper.view.update();
    requestAnimationFrame(loop);
  }

  /* ---------------- 初始化(支持 #autostart / #done / #select=k 便于分享与自测) ---------------- */
  function init() {
    var hp = new URLSearchParams(location.hash.slice(1));
    if (hp.has('autostart')) state.running = true;
    if (hp.has('done')) { state.theta = geom().thN; state.finished = true; state.running = false; }
    var sk = parseInt(hp.get('select') || '0', 10);
    if (sk >= 1 && sk <= state.N) state.selected = sk;

    syncOutputs();
    computeLayout();
    rebuildGuide();
    rebuildCollet();
    rebuildMarkers();
    rebuildSelection();
    updateSelPanel();
    updateButtons();
    updateStats();
    requestAnimationFrame(loop);
  }

  try {
    init();
  } catch (err) {
    console.error('[hairspring] init failed:', err);
    var d = document.createElement('div');
    d.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;padding:28px;' +
      'color:#ffb4b4;font:14px/1.8 "Segoe UI","Microsoft YaHei",sans-serif;background:#0a0e18;z-index:20;text-align:center';
    d.textContent = '页面初始化失败：' + (err && err.message ? err.message : String(err)) +
      '。请确认 vendor/paper-full.min.js 存在且可访问。';
    stage.appendChild(d);
  }
})();
