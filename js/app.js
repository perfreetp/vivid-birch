/*
 * 梭子穿筘演示 —— Paper.js 渲染与交互层
 * 依赖：window.paper（Paper.js 0.12）、window.ReedSim（js/sim.js）
 */
(function () {
  'use strict';

  var RS = window.ReedSim;
  var paper = window.paper;
  if (!RS || !paper) {
    var st0 = document.getElementById('statusText');
    if (st0) st0.textContent = '脚本加载失败：请检查 vendor/paper-full.min.js 与 js/sim.js';
    return;
  }
  var P = paper;

  var cv = document.getElementById('cv');
  var stage = document.getElementById('stage');
  paper.setup(cv);

  function $(id) { return document.getElementById(id); }
  var ui = {
    k: $('reedK'), kValue: $('kValue'), kPitchHint: $('kPitchHint'),
    tick: $('kCritTick'), tickLabel: $('kCritLabel'),
    shed: $('shedSwitch'), shedText: $('shedStateText'), hValue: $('hValue'),
    play: $('playBtn'), restart: $('restartBtn'), preset: $('presetBtn'),
    pill: $('statusPill'), status: $('statusText'),
    banner: $('blockBanner'), bannerText: $('blockBannerText'), bannerSub: $('blockBannerSub'),
    mPitch: $('mPitch'), mPitchSub: $('mPitchSub'),
    mDensity: $('mDensity'), mDensitySub: $('mDensitySub'),
    mYield: $('mYield'), mYieldSub: $('mYieldSub'),
    mPassed: $('mPassed'), mPassedSub: $('mPassedSub'),
    mShed: $('mShed'), mShedSub: $('mShedSub'),
    mBlocker: $('mBlocker'), mBlockerSub: $('mBlockerSub'), blockerMetric: $('blockerMetric')
  };

  var COL = {
    dent: '#55657a', dentRail: '#3d4a5c',
    yarn: '#2f6fb0', yarnBlock: '#d92d20',
    wood: '#9a5b27', woodDark: '#6f3f16', woodLight: '#cf9250', bobbin: '#f1e6cd',
    red: '#d92d20', green: '#2f9e44', amber: '#b7791f', ink: '#2c261c', muted: '#6b6150',
    panel: 'rgba(255,252,244,0.94)', line: '#d9cfb8'
  };
  var FONT = '"Microsoft YaHei","PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",sans-serif';
  var N_SAMP = 30;

  // ---------------- 仿真状态 ----------------
  var K = RS.CFG.K_DEFAULT;
  var shedOn = false;
  var userActed = false;
  var layout = RS.buildLayout(stage.clientWidth || 1200, stage.clientHeight || 560, K);
  var sim = RS.createState(layout, { K: K, shedOn: false });

  // ---------------- Paper 分组（创建顺序即叠放顺序） ----------------
  var reedGroup = new P.Group();
  var yarnGroup = new P.Group();
  var shuttleGroup = new P.Group();
  var shedGroup = new P.Group();
  var annoGroup = new P.Group();
  var fxGroup = new P.Group();

  var V = {}; // 每帧更新的图元引用

  function addTo(g, item) { g.addChild(item); return item; }
  function clearGroup(g) { while (g.children.length) g.children[0].remove(); }

  function resizeCanvas() {
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    paper.view.setViewSize(new P.Size(Math.round(w), Math.round(h)));
  }

  // ---------------- 场景构建（K / 尺寸变化时重建） ----------------
  function buildScene() {
    clearGroup(reedGroup); clearGroup(yarnGroup); clearGroup(shuttleGroup);
    clearGroup(shedGroup); clearGroup(annoGroup); clearGroup(fxGroup);
    V = {};
    var L = sim.L, U = L.U;

    // —— 筘框上下横梁 ——
    var railX0 = L.dents[0] - 16 * U, railX1 = L.dents[L.N] + 16 * U;
    addTo(reedGroup, new P.Path.Rectangle(
      new P.Rectangle(railX0, L.yTop - 13, railX1 - railX0, 9 * U), 4 * U)
    ).fillColor = new P.Color(COL.dentRail);
    addTo(reedGroup, new P.Path.Rectangle(
      new P.Rectangle(railX0, L.yBot + 4, railX1 - railX0, 9 * U), 4 * U)
    ).fillColor = new P.Color(COL.dentRail);
    // 两端立柱
    addTo(reedGroup, new P.Path.Rectangle(new P.Rectangle(L.dents[0] - 22 * U, L.yTop - 16, 9 * U, L.yBot - L.yTop + 32)))
      .fillColor = new P.Color('#46536a');
    addTo(reedGroup, new P.Path.Rectangle(new P.Rectangle(L.dents[L.N] + 13 * U, L.yTop - 16, 9 * U, L.yBot - L.yTop + 32)))
      .fillColor = new P.Color('#46536a');

    // —— 筘齿（一排竖直钢齿） ——
    V.dentPaths = [];
    for (var i = 0; i <= L.N; i++) {
      var dx = L.dents[i];
      var dent = new P.Path({
        segments: [[dx, L.yTop], [dx, L.yBot]],
        strokeColor: COL.dent, strokeWidth: 3.1 * Math.max(U, 0.82), strokeCap: 'square'
      });
      addTo(reedGroup, dent);
      V.dentPaths.push(dent);
      // 每 5 齿标序号
      if (i % 5 === 0 || i === L.N) {
        var t = new P.PointText({
          point: [dx, L.yBot + 20], content: String(i + 1),
          fontFamily: FONT, fontSize: 10.5 * Math.max(U, 0.9), fillColor: COL.muted, justification: 'center'
        });
        addTo(reedGroup, t);
      }
    }

    // —— 梭道路径（虚线，随开口层位上下移动） ——
    V.lanePath = new P.Path({
      segments: [[L.xLeft - 24, sim.sy], [L.xRight + 24, sim.sy]],
      strokeColor: new P.Color(COL.steel || '#55657a'), strokeWidth: 1.3,
      strokeDashArray: [7, 9], opacity: 0.4
    });
    V.lanePath.strokeColor = new P.Color('#55657a');
    addTo(reedGroup, V.lanePath);

    // —— 经纱：每齿隙一根细线，预分配采样点，每帧改坐标 ——
    V.yarnPaths = [];
    var yA = L.yTop - 42 * U, yB = L.yBot + 42 * U;
    for (var j = 0; j < L.yarns.length; j++) {
      var y = L.yarns[j];
      var segs = [];
      for (var k = 0; k < N_SAMP; k++) {
        var yy = yA + (yB - yA) * k / (N_SAMP - 1);
        segs.push([y.x0, yy]);
      }
      var path = new P.Path({
        segments: segs, strokeColor: COL.yarn, strokeWidth: 1.5,
        strokeCap: 'round', strokeJoin: 'round', opacity: 0.95
      });
      addTo(yarnGroup, path);
      V.yarnPaths.push(path);
      y._path = path;
    }
    V.yarnRange = { yA: yA, yB: yB };

    // —— 梭子（船形胶囊 + 内腔 + 纡子），以原点为中心 ——
    var Wd = L.g.W, Ln = L.g.LEN;
    var shadow = new P.Path.Ellipse(new P.Rectangle(-Ln * 0.48, Wd * 0.28, Ln * 0.96, Wd * 0.42));
    shadow.fillColor = new P.Color('rgba(70,48,18,0.20)');
    addTo(shuttleGroup, shadow);
    var hull = new P.Path.Rectangle(new P.Rectangle(-Ln / 2, -Wd / 2, Ln, Wd), Wd / 2);
    hull.fillColor = new P.Color(COL.wood);
    hull.strokeColor = new P.Color(COL.woodDark); hull.strokeWidth = 2;
    addTo(shuttleGroup, hull);
    var inner = new P.Path.Rectangle(
      new P.Rectangle(-Ln / 2 + 15 * U, -Wd / 2 + 7 * U, Ln - 30 * U, Wd - 14 * U), (Wd - 14 * U) / 2);
    inner.fillColor = new P.Color(COL.woodLight);
    inner.strokeColor = new P.Color('rgba(90,55,20,0.55)'); inner.strokeWidth = 1;
    addTo(shuttleGroup, inner);
    var bob = new P.Path.Rectangle(
      new P.Rectangle(-Ln * 0.27, -5.2 * U, Ln * 0.54, 10.4 * U), 5.2 * U);
    bob.fillColor = new P.Color(COL.bobbin);
    bob.strokeColor = new P.Color('#b3a074'); bob.strokeWidth = 1;
    addTo(shuttleGroup, bob);
    for (var r = -2; r <= 2; r++) {
      var ring = new P.Path({
        segments: [[r * Ln * 0.085, -5.2 * U], [r * Ln * 0.085, 5.2 * U]],
        strokeColor: 'rgba(150,120,70,0.8)', strokeWidth: 1
      });
      addTo(shuttleGroup, ring);
    }
    // 卡住时的红色描边告警
    V.shuttleAlert = new P.Path.Rectangle(new P.Rectangle(-Ln / 2 - 3, -Wd / 2 - 3, Ln + 6, Wd + 6), Wd / 2 + 3);
    V.shuttleAlert.strokeColor = new P.Color(COL.red); V.shuttleAlert.strokeWidth = 3;
    V.shuttleAlert.fillColor = null; V.shuttleAlert.opacity = 0;
    addTo(shuttleGroup, V.shuttleAlert);
    shuttleGroup.position.set(sim.sx, sim.sy);

    // —— 齿距标注（跟随梭位所在齿隙） ——
    V.pLine = new P.Path({ segments: [[0, 0], [1, 0]], strokeColor: COL.steel2 || '#3d4a5c', strokeWidth: 1.4 });
    V.pLine.strokeColor = new P.Color('#3d4a5c');
    addTo(annoGroup, V.pLine);
    V.pTickL = new P.Path({ segments: [[0, -5], [0, 5]], strokeColor: '#3d4a5c', strokeWidth: 1.4 });
    V.pTickR = new P.Path({ segments: [[0, -5], [0, 5]], strokeColor: '#3d4a5c', strokeWidth: 1.4 });
    addTo(annoGroup, V.pTickL); addTo(annoGroup, V.pTickR);
    V.pText = new P.PointText({
      point: [0, 0], content: '', fontFamily: FONT, fontSize: 12.5,
      fontWeight: '700', fillColor: COL.ink, justification: 'center'
    });
    addTo(annoGroup, V.pText);

    // —— 让位量标注（ nominal -> 鼓包顶点 ） ——
    V.dLine = new P.Path({ segments: [[0, 0], [1, 0]], strokeColor: COL.yarnBlock, strokeWidth: 1.6 });
    V.dTickL = new P.Path({ segments: [[0, -5], [0, 5]], strokeColor: COL.yarnBlock, strokeWidth: 1.6 });
    V.dTickR = new P.Path({ segments: [[0, -5], [0, 5]], strokeColor: COL.yarnBlock, strokeWidth: 1.6 });
    addTo(annoGroup, V.dLine); addTo(annoGroup, V.dTickL); addTo(annoGroup, V.dTickR);
    V.dText = new P.PointText({
      point: [0, 0], content: '', fontFamily: FONT, fontSize: 12.5,
      fontWeight: '800', fillColor: COL.yarnBlock, justification: 'center'
    });
    addTo(annoGroup, V.dText);

    // —— 挡路纱标记环（原点为中心，每帧定位） ——
    V.blockRing = new P.Path.Circle(new P.Point(0, 0), 13);
    V.blockRing.strokeColor = new P.Color(COL.red); V.blockRing.strokeWidth = 3;
    V.blockRing.fillColor = new P.Color('rgba(217,45,32,0.14)');
    addTo(fxGroup, V.blockRing);
    V.pulseRing = new P.Path.Circle(new P.Point(0, 0), 14);
    V.pulseRing.strokeColor = new P.Color(COL.red); V.pulseRing.strokeWidth = 2;
    V.pulseRing.fillColor = null;
    addTo(fxGroup, V.pulseRing);
    V.ringK = 1; V.pulseK = 1;

    // —— 挡路标签 chip + 引导线 ——
    V.chipGroup = new P.Group();
    var chipW = 214, chipH = 46;
    V.chipRect = new P.Path.Rectangle(new P.Rectangle(-chipW / 2, -chipH / 2, chipW, chipH), 11);
    V.chipRect.fillColor = new P.Color(COL.red);
    V.chipRect.shadowColor = new P.Color('rgba(217,45,32,0.4)'); V.chipRect.shadowBlur = 16;
    addTo(V.chipGroup, V.chipRect);
    V.chipText = new P.PointText({
      point: [0, -9], content: '', fontFamily: FONT, fontSize: 14, fontWeight: '800',
      fillColor: '#ffffff', justification: 'center', leading: 17
    });
    addTo(V.chipGroup, V.chipText);
    V.chipSub = new P.PointText({
      point: [0, 12], content: '', fontFamily: FONT, fontSize: 11.5, fontWeight: '500',
      fillColor: 'rgba(255,255,255,0.92)', justification: 'center'
    });
    addTo(V.chipGroup, V.chipSub);
    addTo(annoGroup, V.chipGroup);
    V.leader = new P.Path({
      segments: [[0, 0], [0, 0]], strokeColor: COL.red, strokeWidth: 1.8,
      strokeDashArray: [5, 4], opacity: 0.9
    });
    addTo(annoGroup, V.leader);

    // —— “通过”浮动标签 ——
    V.passTag = new P.PointText({
      point: [0, 0], content: '✓ 间隙足够，通过！', fontFamily: FONT, fontSize: 17,
      fontWeight: '800', fillColor: COL.green, justification: 'center'
    });
    addTo(annoGroup, V.passTag);

    // —— 右上角开口剖面小图 ——
    V.shed = null;
    if (L.W >= 860) {
      var pw = 252, ph = 118, px = L.W - pw - 14, py = 14;
      var panel = new P.Path.Rectangle(new P.Rectangle(px, py, pw, ph), 12);
      panel.fillColor = new P.Color(COL.panel); panel.strokeColor = new P.Color(COL.line); panel.strokeWidth = 1;
      addTo(shedGroup, panel);
      var title = new P.PointText({
        point: [px + 14, py + 21], content: '开口剖面（踏板状态）', fontFamily: FONT,
        fontSize: 12.5, fontWeight: '700', fillColor: COL.ink
      });
      addTo(shedGroup, title);
      var stateTxt = new P.PointText({
        point: [px + pw - 14, py + 21], content: shedOn ? '大开口' : '小开口', fontFamily: FONT,
        fontSize: 12.5, fontWeight: '800', fillColor: shedOn ? COL.green : COL.amber, justification: 'right'
      });
      addTo(shedGroup, stateTxt);
      var cx = px + pw / 2, cy0 = py + 72;
      var topLine = new P.Path({ segments: [[px + 18, cy0], [px + pw - 18, cy0]], strokeColor: COL.yarn, strokeWidth: 1.8 });
      var botLine = new P.Path({ segments: [[px + 18, cy0], [px + pw - 18, cy0]], strokeColor: COL.yarn, strokeWidth: 1.8 });
      addTo(shedGroup, topLine); addTo(shedGroup, botLine);
      var mini = new P.Path.Rectangle(new P.Rectangle(cx - 17, cy0 - 6.5, 34, 13), 6.5);
      mini.fillColor = new P.Color(COL.wood); mini.strokeColor = new P.Color(COL.woodDark); mini.strokeWidth = 1.5;
      addTo(shedGroup, mini);
      var hx = px + pw - 26;
      var hArrow = new P.Path({ segments: [[hx, cy0 - 20], [hx, cy0 + 20]], strokeColor: COL.muted, strokeWidth: 1.3, strokeCap: 'round' });
      var hTickT = new P.Path({ segments: [[hx - 4, cy0 - 20], [hx + 4, cy0 - 20]], strokeColor: COL.muted, strokeWidth: 1.3 });
      var hTickB = new P.Path({ segments: [[hx - 4, cy0 + 20], [hx + 4, cy0 + 20]], strokeColor: COL.muted, strokeWidth: 1.3 });
      var hTxt = new P.PointText({
        point: [hx - 8, cy0 + 4], content: 'h', fontFamily: FONT, fontSize: 12,
        fontStyle: 'italic', fontWeight: '700', fillColor: COL.muted, justification: 'right'
      });
      addTo(shedGroup, hArrow); addTo(shedGroup, hTickT); addTo(shedGroup, hTickB); addTo(shedGroup, hTxt);
      V.shed = { px: px, py: py, pw: pw, ph: ph, cx: cx, cy0: cy0, hx: hx, topLine: topLine, botLine: botLine, stateTxt: stateTxt, hArrow: hArrow, hTickT: hTickT, hTickB: hTickB };
    }
  }

  // ---------------- 每帧渲染 ----------------
  function activeGapIndex() {
    var L = sim.L;
    if (sim.mode === 'blocked' && sim.blocked) return sim.blocked.j;
    var nx = sim.sx + sim.dir * L.g.a;
    for (var i = 0; i < L.N; i++) {
      if (nx >= L.dents[i] && nx <= L.dents[i + 1]) return i;
    }
    var best = 0, bd = Infinity;
    for (var j = 0; j < L.N; j++) {
      var c = (L.dents[j] + L.dents[j + 1]) / 2;
      var d = Math.abs(c - nx);
      if (d < bd) { bd = d; best = j; }
    }
    return best;
  }

  function maxBowYarn() {
    var best = null, bv = 1.2;
    for (var i = 0; i < sim.L.yarns.length; i++) {
      var y = sim.L.yarns[i];
      if (y.bow > bv) { bv = y.bow; best = y; }
    }
    return best;
  }

  function scaleRing(ring, targetK, trackKey, center) {
    var cur = V[trackKey] || 1;
    var dk = targetK / cur;
    if (Math.abs(dk - 1) > 0.001) ring.scale(dk, dk, center);
    V[trackKey] = targetK;
  }

  function render() {
    var L = sim.L, U = L.U, t = sim.time;

    // 纱线形变
    var yr = V.yarnRange;
    var BOW = L.g.BOW_LEN;
    for (var i = 0; i < L.yarns.length; i++) {
      var y = L.yarns[i], path = V.yarnPaths[i];
      var isBlock = sim.mode === 'blocked' && sim.blocked === y;
      var d = sim.dir * y.bow;
      var pts = path.segments;
      for (var k = 0; k < N_SAMP; k++) {
        var yy = yr.yA + (yr.yB - yr.yA) * k / (N_SAMP - 1);
        var tt = Math.abs(yy - sim.sy) / BOW;
        var bump = tt < 1 ? 0.5 * (1 + Math.cos(Math.PI * tt)) : 0;
        var xx = y.x0 + d * bump + (y.bow > 0.4 ? sim.dir * 1.4 * U * bump : 0);
        pts[k].point.set(xx, yy);
      }
      path.strokeColor = new P.Color(isBlock ? COL.yarnBlock : COL.yarn);
      path.strokeWidth = isBlock ? 2.9 : 1.5;
      path.shadowBlur = isBlock ? 16 : 0;
      if (isBlock) path.shadowColor = new P.Color('rgba(217,45,32,0.55)');
    }

    // 梭子位置 / 告警
    shuttleGroup.position.set(sim.sx, sim.sy);
    V.shuttleAlert.opacity = sim.mode === 'blocked' ? (0.5 + 0.35 * Math.sin(t * 6)) : 0;

    // 路径虚线随层位
    V.lanePath.segments[0].point.set(L.xLeft - 24, sim.sy);
    V.lanePath.segments[1].point.set(L.xRight + 24, sim.sy);

    // 齿距标注（当前齿隙）
    var gi = activeGapIndex();
    var gy = L.yarns[gi];
    var px0 = L.dents[gi], px1 = L.dents[gi + 1];
    var pyDim = L.yBot + 44;
    V.pLine.segments[0].point.set(px0, pyDim);
    V.pLine.segments[1].point.set(px1, pyDim);
    V.pTickL.segments[0].point.set(px0, pyDim - 5);
    V.pTickL.segments[1].point.set(px0, pyDim + 5);
    V.pTickR.segments[0].point.set(px1, pyDim - 5);
    V.pTickR.segments[1].point.set(px1, pyDim + 5);
    V.pText.point.set((px0 + px1) / 2, pyDim + 18);
    V.pText.content = 'p=' + gy.p.toFixed(1) + 'px';

    // 让位量标注（挡路纱优先，否则鼓包最大的纱）
    var ay = (sim.mode === 'blocked' && sim.blocked) ? sim.blocked : maxBowYarn();
    if (ay && ay.bow > 1.2) {
      var apexX = ay.x0 + sim.dir * (ay.bow + 1.4 * U);
      var dyDim = sim.sy - L.g.W / 2 - 24 * U;
      var col = (sim.mode === 'blocked' && sim.blocked === ay) ? COL.yarnBlock : COL.yarn;
      V.dLine.strokeColor = new P.Color(col);
      V.dTickL.strokeColor = new P.Color(col);
      V.dTickR.strokeColor = new P.Color(col);
      V.dText.fillColor = new P.Color(col);
      V.dLine.segments[0].point.set(ay.x0, dyDim);
      V.dLine.segments[1].point.set(apexX, dyDim);
      V.dTickL.segments[0].point.set(ay.x0, dyDim - 5);
      V.dTickL.segments[1].point.set(ay.x0, dyDim + 5);
      V.dTickR.segments[0].point.set(apexX, dyDim - 5);
      V.dTickR.segments[1].point.set(apexX, dyDim + 5);
      V.dText.point.set((ay.x0 + apexX) / 2, dyDim - 9);
      V.dText.content = 'δ=' + ay.bow.toFixed(1);
      V.dLine.opacity = V.dTickL.opacity = V.dTickR.opacity = V.dText.opacity = 1;
    } else {
      V.dLine.opacity = V.dTickL.opacity = V.dTickR.opacity = V.dText.opacity = 0;
    }

    // 挡路标记 / chip / 引导线
    if (sim.mode === 'blocked' && sim.blocked) {
      var b = sim.blocked;
      var bApex = b.x0 + sim.dir * (b.bow + 1.4 * U);
      var cx = bApex, cyy = sim.sy;
      V.blockRing.visible = true; V.pulseRing.visible = true;
      V.blockRing.position.set(cx, cyy);
      V.pulseRing.position.set(cx, cyy);
      var rMain = 12 + 2.5 * Math.sin(t * 6) + sim.impact * 9;
      scaleRing(V.blockRing, rMain / 13, 'ringK', new P.Point(cx, cyy));
      var phase = (t * 0.85) % 1;
      var rPulse = 14 + phase * 26;
      scaleRing(V.pulseRing, rPulse / 14, 'pulseK', new P.Point(cx, cyy));
      V.pulseRing.opacity = (1 - phase) * 0.8;

      var chipX = Math.max(118, Math.min(L.W - 118, b.x0));
      var chipY = L.yTop - 40;
      V.chipGroup.visible = true; V.leader.visible = true;
      V.chipGroup.position.set(chipX, chipY);
      V.chipText.content = '第 ' + (b.j + 1) + ' 根经纱挡路';
      V.chipSub.content = '卡在第 ' + (b.j + 1) + '–' + (b.j + 2) + ' 齿之间';
      V.leader.segments[0].point.set(chipX, chipY + 23);
      V.leader.segments[1].point.set(cx, cyy - 10);
    } else {
      V.blockRing.visible = false; V.pulseRing.visible = false;
      V.chipGroup.visible = false; V.leader.visible = false;
    }

    // 通过标签
    if (sim.flash > 0.05) {
      V.passTag.visible = true;
      V.passTag.opacity = Math.min(1, sim.flash * 1.4);
      V.passTag.point.set(sim.sx, sim.sy - L.g.W / 2 - 46 * U);
    } else V.passTag.visible = false;

    // 开口剖面小图
    if (V.shed) {
      var sd = V.shed;
      var gapDraw = 10 + sim.h * 0.95;
      var yTopL = sd.cy0 - gapDraw / 2, yBotL = sd.cy0 + gapDraw / 2;
      sd.topLine.segments[0].point.set(sd.px + 18, yTopL);
      sd.topLine.segments[1].point.set(sd.px + sd.pw - 18, yTopL);
      sd.botLine.segments[0].point.set(sd.px + 18, yBotL);
      sd.botLine.segments[1].point.set(sd.px + sd.pw - 18, yBotL);
      sd.hArrow.segments[0].point.set(sd.hx, yTopL + 3);
      sd.hArrow.segments[1].point.set(sd.hx, yBotL - 3);
      sd.hTickT.segments[0].point.set(sd.hx - 4, yTopL + 3);
      sd.hTickT.segments[1].point.set(sd.hx + 4, yTopL + 3);
      sd.hTickB.segments[0].point.set(sd.hx - 4, yBotL - 3);
      sd.hTickB.segments[1].point.set(sd.hx + 4, yBotL - 3);
      sd.stateTxt.content = shedOn ? '大开口' : '小开口';
      sd.stateTxt.fillColor = new P.Color(shedOn ? COL.green : COL.amber);
    }
  }

  // ---------------- DOM 读数（~8Hz） ----------------
  var roAcc = 1;
  function updateReadouts(dt) {
    roAcc += dt;
    if (roAcc < 0.12) return;
    roAcc = 0;
    var L = sim.L;
    var gi = activeGapIndex();
    var gy = L.yarns[gi];
    var mm = gy.p / L.U / RS.CFG.PX_PER_MM;
    ui.mPitch.textContent = gy.p.toFixed(1) + ' px';
    ui.mPitchSub.textContent = '≈ ' + mm.toFixed(2) + ' mm（标称 ' + (100 / K).toFixed(2) + ' mm）';

    ui.mDensity.textContent = K + ' 根/10cm';
    ui.mDensitySub.textContent = '≈ ' + (K * 10) + ' 根/m · 每齿隙 1 根经纱';

    var ay = (sim.mode === 'blocked' && sim.blocked) ? sim.blocked : maxBowYarn();
    if (ay) {
      ui.mYield.textContent = ay.bow.toFixed(1) + ' px';
      ui.mYieldSub.textContent = '需 δ=' + ay.need.toFixed(1) + ' · 可 δ=' + ay.cap.toFixed(1) + ' px';
    } else { ui.mYield.textContent = '0.0 px'; ui.mYieldSub.textContent = '梭子尚未接触经纱'; }

    ui.mPassed.textContent = sim.passedLeg + ' / ' + (L.N + 1);
    ui.mPassedSub.textContent = '本程已过筘齿（全程共 ' + (L.N + 1) + ' 齿）';

    ui.mShed.textContent = shedOn ? '大开口' : '小开口';
    ui.mShedSub.textContent = 'h=' + (shedOn ? RS.CFG.H_ON : RS.CFG.H_OFF) +
      ' · 梭道层位 ' + (sim.lane > 0 ? '偏下' : '偏上');

    if (sim.mode === 'blocked' && sim.blocked) {
      var b = sim.blocked;
      ui.mBlocker.textContent = '第 ' + (b.j + 1) + ' 根';
      ui.mBlockerSub.textContent = '第 ' + (b.j + 1) + '–' + (b.j + 2) + ' 齿间 · ' +
        (b.need > b.cap ? '让位不足' : '间隙恢复中');
      ui.blockerMetric.classList.add('is-block');
      ui.blockerMetric.style.borderColor = '#f0c4bf';
    } else {
      ui.mBlocker.textContent = '无';
      ui.mBlockerSub.textContent = sim.playing ? '梭子通行中' : '已暂停';
      ui.blockerMetric.classList.remove('is-block');
    }

    // 状态胶囊 + 横幅
    ui.pill.classList.remove('blocked', 'paused', 'pass');
    if (!sim.playing) {
      ui.pill.classList.add('paused');
      ui.status.textContent = '已暂停（K=' + K + '，' + (shedOn ? '大开口' : '小开口') + '）';
      ui.banner.hidden = true;
    } else if (sim.mode === 'blocked' && sim.blocked) {
      var bb = sim.blocked;
      ui.pill.classList.add('blocked');
      ui.status.textContent = '梭子卡住：第 ' + (bb.j + 1) + ' 根经纱挡路';
      ui.banner.hidden = false;
      ui.bannerText.textContent = '🛑 第 ' + (bb.j + 1) + ' 根经纱挡住梭子（第 ' + (bb.j + 1) + '–' + (bb.j + 2) + ' 齿之间）';
      ui.bannerSub.textContent = '齿距 ' + bb.p.toFixed(1) + ' px · 需让位 ' + bb.need.toFixed(1) +
        ' / 可让位 ' + bb.cap.toFixed(1) + ' px —— 调小筘号或踩下踏板后自动继续';
    } else {
      ui.banner.hidden = true;
      if (sim.flash > 0.3) {
        ui.pill.classList.add('pass');
        ui.status.textContent = '间隙足够，梭子自动继续穿行';
      } else {
        ui.status.textContent = '梭子往返运行中 · ' + (sim.dir > 0 ? '沿纬向向右 →' : '← 沿纬向向左');
      }
    }
  }

  // ---------------- 控件 ----------------
  function pitchHintText() {
    return RS.pitchNom(K, layout.U).toFixed(1) + ' px ≈ ' + (100 / K).toFixed(2) + ' mm';
  }
  function updateTick() {
    var kc = RS.kCrit(RS.shedH(shedOn, 1), 0.97);
    var pct = (kc - RS.CFG.K_MIN) / (RS.CFG.K_MAX - RS.CFG.K_MIN) * 100;
    ui.tick.style.left = pct.toFixed(1) + '%';
    ui.tickLabel.textContent = '临界 ≈' + Math.round(kc);
  }
  function syncShedUI() {
    ui.shedText.textContent = shedOn ? '踏板踩下 · 大开口' : '踏板松开 · 小开口';
    ui.shedText.className = shedOn ? 'on' : 'off';
    ui.hValue.textContent = shedOn ? RS.CFG.H_ON : RS.CFG.H_OFF;
  }

  var rebuildQueued = false;
  function scheduleRebuild() { rebuildQueued = true; }
  function doRebuild() {
    resizeCanvas();
    layout = RS.buildLayout(stage.clientWidth, stage.clientHeight, K);
    RS.attachLayout(sim, layout);
    sim.K = K;
    buildScene();
    ui.kPitchHint.textContent = pitchHintText();
  }

  ui.k.addEventListener('input', function () {
    userActed = true;
    K = parseInt(ui.k.value, 10);
    ui.kValue.textContent = String(K);
    ui.kPitchHint.textContent = pitchHintText();
    scheduleRebuild();
  });
  ui.shed.addEventListener('change', function () {
    userActed = true;
    shedOn = ui.shed.checked;
    sim.shedOn = shedOn;
    syncShedUI();
    updateTick();
  });
  ui.shed.addEventListener('input', function () {
    userActed = true;
    shedOn = ui.shed.checked;
    sim.shedOn = shedOn;
    syncShedUI();
    updateTick();
  });
  ui.play.addEventListener('click', function () {
    userActed = true;
    sim.playing = !sim.playing;
    ui.play.textContent = sim.playing ? '暂停' : '继续';
  });
  ui.restart.addEventListener('click', function () {
    userActed = true;
    RS.resetRun(sim);
    sim.playing = true;
    ui.play.textContent = '暂停';
  });
  ui.preset.addEventListener('click', function () {
    userActed = true;
    K = RS.CFG.K_DEFAULT;
    shedOn = false;
    ui.k.value = String(K);
    ui.kValue.textContent = String(K);
    ui.shed.checked = false;
    sim.shedOn = false;
    syncShedUI();
    updateTick();
    doRebuild();
    RS.resetRun(sim);
    sim.playing = true;
    ui.play.textContent = '暂停';
  });

  // 尺寸响应
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(function () { scheduleRebuild(); });
    ro.observe(stage);
  }
  window.addEventListener('resize', function () { scheduleRebuild(); });

  // ---------------- 启动 ----------------
  resizeCanvas();
  buildScene();
  syncShedUI();
  updateTick();
  ui.kPitchHint.textContent = pitchHintText();

  // 首屏即呈现“预置临界卡住”布局：同步快进到梭子撞上关键隙。
  // 加 ?live=1 可跳过快进，直接从左端实时运行。
  if (!/[?&]live=1/.test(location.search)) {
    for (var fi = 0; fi < 1200 && sim.mode !== 'blocked'; fi++) RS.step(sim, 1 / 60);
    sim.impact = 0;
  }
  var blockedIdle = 0;

  // 调试/评测钩子
  window.ReedDemo = { RS: RS, get sim() { return sim; }, get layout() { return layout; }, rebuild: doRebuild };

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (rebuildQueued) { rebuildQueued = false; doRebuild(); }
    RS.step(sim, dt);
    // 无人操作时自动循环：在卡点停留数秒后，从左端重新穿行演示
    if (!userActed) {
      if (sim.mode === 'blocked') {
        blockedIdle += dt;
        if (blockedIdle > 7) { RS.resetRun(sim); blockedIdle = 0; }
      } else blockedIdle = 0;
    }
    render();
    updateReadouts(dt);
    paper.view.update();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
