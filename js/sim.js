/*
 * 梭子穿筘演示 —— 纯仿真核心（无 DOM / Paper 依赖，可在 Node 中测试）
 *
 * 简化几何模型（与页面公式说明一致）：
 *   齿距 p        : 由筘号 K（齿/10cm）换算，p_nom = C*U / K（场景 px，15*U px = 1 mm）
 *   局部齿距 p_j  : 每根纱所在齿隙按确定性公差 f_j 微调（关键齿隙 B 刻意最紧 0.97）
 *   需让位 δ需     : δ_need = Q * max(0, W*U - p_j)，W 为梭子等效宽度
 *   可让位 δ可     : δ_cap  = max(0, p_j/2 - CLEAR*U) + K_H * h
 *                    第一项是纱线在齿间到齿壁的几何行程，第二项是开口提供的余量
 *   δ需 > δ可     : 该纱挡路，梭子停在“鼻端恰好把纱推到让位极限”的位置
 * U 为响应式场景缩放（窄屏等比缩小整套机构，判据比值不变）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReedSim = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  var CFG = {
    K_MIN: 40, K_MAX: 110, K_DEFAULT: 55,   // 筘号滑杆范围 / 预置临界
    C: 1500,                 // p_nom(px, U=1) = C / K  =>  15 px/mm
    PX_PER_MM: 15,
    W: 56,                   // 梭子等效宽度（与画面船形宽度一致，设计 px）
    Q: 0.5,                  // 让位需求系数：半幅过盈
    CLEAR: 2.0,              // 齿厚/纱径折算的间隙扣除（设计 px）
    K_H: 0.216,              // 开口余量系数
    H_OFF: 16,               // 踏板松开：小开口（设计 px）
    H_ON: 64,                // 踏板踩下：大开口（设计 px）
    SHUTTLE_LEN: 232,        // 梭子总长（沿纬向，设计 px）
    ENG: 56,                 // 纱线遭遇包络过渡长度（设计 px）
    BOW_LEN: 172,            // 让位鼓包半宽（沿经向画面，设计 px）
    SPEED: 178,              // 梭子行进速度（设计 px/s）
    TURN_PAUSE: 0.45,        // 到端换向停顿 s
    BLOCK_EPS: 0.005,        // 判定“挡路”的差值阈值 px（任何真实过盈都停）
    RECOVER_EPS: 0.35        // 卡住后恢复所需的余量迟滞 px（防临界抖动）
  };

  function pitchNom(K, U) { return CFG.C * (U || 1) / K; }

  // 临界齿距：need(p) = cap(p,h) 的解（U 约去）
  function pCrit(h) {
    return (CFG.Q * CFG.W + CFG.CLEAR - CFG.K_H * h) / (CFG.Q + 0.5);
  }
  // 当前开口下，关键紧隙 fB 对应的临界筘号
  function kCrit(h, fB) { return fB * CFG.C / pCrit(h); }

  function needFor(pLocal, U) { return CFG.Q * Math.max(0, CFG.W * (U || 1) - pLocal); }
  function capFor(pLocal, h, U) {
    U = U || 1;
    return Math.max(0, pLocal / 2 - CFG.CLEAR * U) + CFG.K_H * h;
  }
  function shedH(on, U) { return (on ? CFG.H_ON : CFG.H_OFF) * (U || 1); }

  // 确定性的齿隙公差（无随机数，保证每次加载布局一致）
  function gapFactors(N, B) {
    var f = [];
    for (var j = 0; j < N; j++) {
      var v = 1 + 0.010 * Math.sin(j * 1.71 + 0.4) + 0.007 * Math.cos(j * 0.93 + 1.1);
      if (j === B) v = 0.97; // 预置的“刚好卡住”关键齿隙
      f.push(v);
    }
    return f;
  }

  // 根据画布尺寸与筘号构建整排筘齿/经纱几何（坐标单位 = 画布 CSS px）
  function buildLayout(W, H, K) {
    var U = Math.min(1, Math.max(0.5, W / 1180), Math.max(0.55, H / 640));
    var g = {
      U: U,
      W: CFG.W * U,
      CLEAR: CFG.CLEAR * U,
      H_OFF: CFG.H_OFF * U,
      H_ON: CFG.H_ON * U,
      LEN: CFG.SHUTTLE_LEN * U,
      a: CFG.SHUTTLE_LEN * U / 2,
      ENG: CFG.ENG * U,
      BOW_LEN: CFG.BOW_LEN * U,
      SPEED: CFG.SPEED * U,
      laneOff: 15 * U,
      laneOn: -24 * U
    };

    var cy = H * 0.52;
    var toothHalf = Math.min(H * 0.31, 232 * Math.max(U, 0.8));
    var yTop = cy - toothHalf;
    var yBot = cy + toothHalf;

    var side = g.a + 26 * U + 16;          // 两端梭箱走廊预留
    var reedX0 = side + 4;
    var reedX1 = W - side - 4;
    var fieldW = Math.max(120, reedX1 - reedX0);

    var pNom = pitchNom(K, U);
    var N = Math.max(6, Math.floor(fieldW / pNom));
    N = Math.min(N, 60); // 密度上限，保证线条可辨
    var B = Math.max(1, Math.min(N - 2, Math.floor(N * 0.62)));

    var factors = gapFactors(N, B);
    var pitches = factors.map(function (f) { return pNom * f; });
    var totalW = pitches.reduce(function (a, b) { return a + b; }, 0);
    var startX = reedX0 + (fieldW - totalW) / 2;

    var x = startX;
    var dents = [];
    var yarns = [];
    for (var i = 0; i <= N; i++) {
      dents.push(x);
      if (i < N) {
        var p = pitches[i];
        yarns.push({
          j: i,
          x0: x + p / 2,      // 齿隙中心（经纱标称位置）
          p: p,                // 该隙局部齿距
          f: factors[i],
          bow: 0,              // 当前渲染让位幅度（平滑后）
          bowTarget: 0,
          prof: 0,             // 遭遇包络 0..1
          need: 0, cap: 0
        });
        x += p;
      }
    }

    return {
      W: W, H: H, U: U, g: g,
      cy: cy, yTop: yTop, yBot: yBot,
      reedX0: reedX0, reedX1: reedX1,
      pNom: pNom, N: N, B: B, factors: factors,
      dents: dents, yarns: yarns,
      xLeft: dents[0] - g.a - 18 * U,
      xRight: dents[N] + g.a + 18 * U
    };
  }

  function createState(L, opts) {
    opts = opts || {};
    var s = {
      L: L,
      K: opts.K != null ? opts.K : CFG.K_DEFAULT,
      shedOn: !!opts.shedOn,
      playing: true,
      mode: 'run',            // 'run' | 'blocked'
      dir: 1,
      sx: L.xLeft,
      sy: L.cy,
      lane: opts.shedOn ? L.g.laneOn : L.g.laneOff,
      h: shedH(!!opts.shedOn, L.U),
      turn: 0,
      blocked: null,
      passedLeg: 0,
      time: 0,
      flash: 0,              // 通过瞬间提示衰减
      impact: 0              // 卡住冲击脉冲
    };
    s.sy = L.cy + s.lane;
    return s;
  }

  // 换筘号/尺寸后挂接新布局，保留行程比例与方向
  function attachLayout(s, L) {
    var prog = (s.sx - s.L.xLeft) / (s.L.xRight - s.L.xLeft);
    if (!isFinite(prog)) prog = 0;
    prog = Math.max(0, Math.min(1, prog));
    var blockedJ = s.blocked ? s.blocked.j : -1;
    s.L = L;
    s.sx = L.xLeft + prog * (L.xRight - L.xLeft);
    s.h = shedH(s.shedOn, L.U);
    s.lane = s.shedOn ? L.g.laneOn : L.g.laneOff;
    s.sy = L.cy + s.lane;
    s.blocked = (blockedJ >= 0 && blockedJ < L.yarns.length) ? L.yarns[blockedJ] : null;
    if (s.mode === 'blocked' && !s.blocked) s.mode = 'run';
  }

  function resetRun(s) {
    s.mode = 'run';
    s.dir = 1;
    s.sx = s.L.xLeft;
    s.turn = 0;
    s.blocked = null;
    s.passedLeg = 0;
    s.flash = 0;
    s.impact = 0;
    s.L.yarns.forEach(function (y) { y.bow = 0; y.bowTarget = 0; y.prof = 0; });
  }

  function setParams(s, K, shedOn) {
    if (K != null) s.K = K;
    if (shedOn != null) s.shedOn = shedOn;
  }

  function step(s, dt) {
    dt = Math.min(dt, 0.05);
    s.time += dt;
    if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 1.4);
    if (s.impact > 0) s.impact = Math.max(0, s.impact - dt * 1.8);

    var L = s.L, g = L.g, U = L.U;

    // 开口高度与梭道层位平滑过渡（开关切换时）
    var hTarget = shedH(s.shedOn, U);
    s.h += (hTarget - s.h) * Math.min(1, dt * 5);
    var laneTarget = s.shedOn ? g.laneOn : g.laneOff;
    s.lane += (laneTarget - s.lane) * Math.min(1, dt * 4);
    s.sy = L.cy + s.lane;

    var a = g.a, E = g.ENG;

    // 每根纱的需求/余量 + 遭遇包络 + 让位幅度平滑
    for (var i = 0; i < L.yarns.length; i++) {
      var y = L.yarns[i];
      y.need = needFor(y.p, U);
      y.cap = capFor(y.p, s.h, U);
      var u = s.dir * (y.x0 - s.sx); // 纱相对梭心沿行进方向的位置（+：在前方）
      var prof;
      if (u >= a) prof = 0;
      else if (u > a - E) prof = (a - u) / E;          // 船头接近，渐压
      else if (u >= -a + E) prof = 1;                    // 梭身经过
      else if (u > -a) prof = (u + a) / E;              // 船尾离开，回弹
      else prof = 0;
      y.prof = prof;
      var target = y.need * prof;
      if (s.mode === 'blocked' && s.blocked === y) target = y.cap; // 挡路纱保持极限让位
      if (target > y.cap) target = y.cap;
      y.bowTarget = target;
      y.bow += (y.bowTarget - y.bow) * Math.min(1, dt * 15);
      if (y.bow < 0.02) y.bow = 0;
    }

    if (!s.playing) { updatePassed(s); return; }

    // 换向停顿
    if (s.turn > 0) {
      s.turn -= dt;
      if (s.turn <= 0) { s.dir *= -1; s.passedLeg = 0; }
      updatePassed(s);
      return;
    }

    // 卡住中：间隙恢复（调筘号或踩踏板）后自动继续
    if (s.mode === 'blocked') {
      var yb = s.blocked;
      if (yb && yb.cap >= yb.need + CFG.RECOVER_EPS) {
        s.mode = 'run';
        s.blocked = null;
        s.flash = 1;
      } else {
        updatePassed(s);
        return;
      }
    }

    var move = g.SPEED * dt;
    var sxNext = s.sx + s.dir * move;

    // 行程端点 -> 换向
    if (s.dir === 1 && sxNext >= L.xRight) {
      s.sx = L.xRight; s.turn = CFG.TURN_PAUSE; updatePassed(s); return;
    }
    if (s.dir === -1 && sxNext <= L.xLeft) {
      s.sx = L.xLeft; s.turn = CFG.TURN_PAUSE; updatePassed(s); return;
    }

    // 找本步内会撞上的“余量不足”纱：停在鼻端推到让位极限的位置
    var hit = null;
    for (var k = 0; k < L.yarns.length; k++) {
      var y = L.yarns[k];
      if (y.cap < y.need - CFG.BLOCK_EPS) {
        var sxStop = y.x0 - s.dir * a + s.dir * y.cap;
        var dist = s.dir * (sxStop - s.sx);
        if (dist > -3 && dist <= move + 0.5) {
          if (!hit || dist < hit.dist) hit = { y: y, sxStop: sxStop, dist: dist };
        }
      }
    }

    if (hit) {
      s.sx = hit.sxStop;
      s.mode = 'blocked';
      s.blocked = hit.y;
      s.impact = 1;
    } else {
      s.sx = sxNext;
    }

    s.prog = (s.sx - L.xLeft) / (L.xRight - L.xLeft);
    updatePassed(s);
  }

  // 本程梭鼻已越过的筘齿数
  function updatePassed(s) {
    var L = s.L, nose = s.sx + s.dir * L.g.a, cnt = 0;
    for (var i = 0; i < L.dents.length; i++) {
      if (s.dir * L.dents[i] <= s.dir * nose - 0.5) cnt++;
    }
    s.passedLeg = cnt;
  }

  return {
    CFG: CFG,
    pitchNom: pitchNom,
    pCrit: pCrit,
    kCrit: kCrit,
    needFor: needFor,
    capFor: capFor,
    shedH: shedH,
    gapFactors: gapFactors,
    buildLayout: buildLayout,
    createState: createState,
    attachLayout: attachLayout,
    resetRun: resetRun,
    setParams: setParams,
    step: step
  };
});
