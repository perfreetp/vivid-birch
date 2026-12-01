/* ai.js — 怪兽运动学 + 距离预判转向 + 速度障碍互避（纯逻辑，可 Node 测试） */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AI = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const CFG = {
    turnRate: 4.2,        // 最大横摆角速度 rad/s
    wheelMax: 1.05,       // 最大舵角 ~60°（HUD 转向角读数上限）
    wheelBase: 30,        // 虚拟轴距 u（自行车模型）
    accel: 320,           // 加速 u/s^2
    decel: 520,           // 减速 u/s^2
    warnClear: 52,        // 障碍表面间距小于此值开始产生斥力（约 1 秒预判）
    repGain: 2.7,         // 楼群斥力强度
    senseExtra: 64,       // 圆心感知半径 = r + senseExtra
    probeTime: 0.95,      // 沿航向预测碰撞的时间窗
    mutualRange: 122,     // 怪兽互避感知距离
    mutualGap: 16,        // 互避期望额外间距（2r 之外）
    horizon: 1.8,         // 最近接近时间预测窗 s
    mutualGain: 2.9,      // 侧向避让强度
    sepGain: 0.7,         // 瞬时分离强度
    lookAhead: 48,        // 纯追踪前视点距离 u
    obstacleCap: 1.6,     // 障碍避让向量幅限
    mutualCap: 2.1,      // 互避向量幅限（保证路口错身有明显横向位移）
    steerSmooth: 10,     // HUD 转向角显示低通频率
    yieldDist: 56,        // 低于此距离且冲突严重时，低优先级者让行
    replanCd: 1.1,        // 路径重规划冷却 s
    dtMax: 0.05
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /** 以最大角速度把当前角逼近目标角 */
  function approachAngle(a, target, maxStep, wrapRad) {
    let d = target - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) <= maxStep) return target;
    return a + Math.sign(d) * maxStep;
  }

  /* ---------------- 楼群：真实距离斥力 + 航向预测偏置 ---------------- */
  function buildingSteer(m, W) {
    let ox = 0, oy = 0;
    let near = null;
    for (const ob of W.buildings) {
      const info = W.obstacleGap(m.pos, m.r, ob);
      if (!near || info.gap < near.gap) near = { gap: info.gap, d: info.d, q: info.q, ob };
      if (info.d < m.r + CFG.senseExtra) {
        const c = info.gap; // 表面净间距（圆心距离 - 包络半径）
        if (c < CFG.warnClear) {
          const t = clamp((CFG.warnClear - c) / CFG.warnClear, 0, 1);
          const w = t * t; // 二次衰减：越近转向越强，且提前平滑介入
          ox += info.nx * w * CFG.repGain;
          oy += info.ny * w * CFG.repGain;
        }
      }
    }

    // 沿当前航向的预测探针：若 0.95s 后会撞上，比较左右候选方向的真实净空，选更宽一侧提前转
    const h = m.heading;
    const probeD = m.speed * CFG.probeTime + m.r + 8;
    const pp = { x: m.pos.x + Math.cos(h) * probeD, y: m.pos.y + Math.sin(h) * probeD };
    const ph = W.nearestObstacle(pp, m.r + 6, W.buildings);
    let bx = 0, by = 0;
    if (ph && ph.gap < 16) {
      let bestSide = 1, bestScore = -Infinity;
      for (const s of [-1, 1]) {
        const ch = h + s * 0.72;
        let minGap = Infinity;
        for (const dd of [16, 32, 48]) {
          const q = { x: m.pos.x + Math.cos(ch) * dd, y: m.pos.y + Math.sin(ch) * dd };
          const info = W.nearestObstacle(q, m.r, W.buildings);
          if (info) minGap = Math.min(minGap, info.gap);
        }
        if (minGap > bestScore) { bestScore = minGap; bestSide = s; }
      }
      const sev = clamp((16 - ph.gap) / 16, 0, 1);
      const rnX = -Math.sin(h), rnY = Math.cos(h); // 航向右侧法向（屏幕坐标系）
      bx = rnX * bestSide * 1.3 * sev;
      by = rnY * bestSide * 1.3 * sev;
    }

    // 沙盘边界软约束
    const bm = 24;
    if (m.pos.x < bm) ox += ((bm - m.pos.x) / bm) * 1.8;
    if (m.pos.x > W.W - bm) ox -= ((m.pos.x - (W.W - bm)) / bm) * 1.8;
    if (m.pos.y < bm) oy += ((bm - m.pos.y) / bm) * 1.8;
    if (m.pos.y > W.H - bm) oy -= ((m.pos.y - (W.H - bm)) / bm) * 1.8;

    return { x: ox + bx, y: oy + by, nearest: near };
  }

  /* 评估沿某一侧舵向绕行时的真实障碍净空（用于决定错身方向） */
  function sideRoom(m, W, baseH, sign) {
    const ch = baseH + sign * 0.8;
    let minGap = Infinity;
    for (const dd of [18, 34, 52]) {
      const q = { x: m.pos.x + Math.cos(ch) * dd, y: m.pos.y + Math.sin(ch) * dd };
      const info = W.nearestObstacle(q, m.r + 2, W.buildings);
      if (info) minGap = Math.min(minGap, info.gap);
    }
    return minGap;
  }

  /* ---------------- 怪兽互避：相对位置 + 双方速度 → 速度障碍几何 ---------------- */
  function mutualSteer(m, mates, W, pdx, pdy) {
    let mx = 0, my = 0;
    let worst = null;
    m.yielding = false;
    m._commit = m._commit || {}; // 对每只怪兽的错身侧承诺（迟滞，避免最近点附近符号抖动）
    const RS = m.r * 2 + CFG.mutualGap; // 期望最近中心距
    const routeH = Math.atan2(pdy, pdx);

    for (const j of mates) {
      if (!j || j === m) continue;
      const rx = j.pos.x - m.pos.x, ry = j.pos.y - m.pos.y; // 相对位置 r（我→对方）
      const d = Math.hypot(rx, ry);
      if (d > CFG.mutualRange) { delete m._commit[j.id]; continue; }

      const vrx = j.vel.x - m.vel.x, vry = j.vel.y - m.vel.y; // 相对速度（含双方各自速度）
      const v2 = vrx * vrx + vry * vry;
      // 最近接近时间 tca 与最近接近点 cp（速度障碍几何）
      const tca = v2 > 1e-6 ? clamp(-(rx * vrx + ry * vry) / v2, 0, CFG.horizon) : 0;
      const cpx = rx + vrx * tca, cpy = ry + vry * tca;
      const dca = Math.hypot(cpx, cpy);
      const hardD = m.r + j.r + 4;

      const conflict = dca < RS || d < hardD;
      if (!conflict) continue;

      const sev = clamp(1 - dca / RS, 0, 1) *
                  clamp((CFG.mutualRange - d) / CFG.mutualRange + 0.3, 0.3, 1);
      // 侧向避让强度按真实间距提前平滑介入：感知边缘即有温和偏置，越近越强
      const dRamp = clamp((CFG.mutualRange - d) / (CFG.mutualRange - hardD), 0, 1);

      // 1) 瞬时分离分量：沿“对方→我”的真实位置方向，仅在很近时介入（主避让仍是速度几何）
      const sx = d > 1e-6 ? -rx / d : -pdx;
      const sy = d > 1e-6 ? -ry / d : -pdy;
      const prox = clamp((hardD + 10 - d) / 12, 0, 1);
      mx += sx * CFG.sepGain * prox;
      my += sy * CFG.sepGain * prox;

      // 2) 侧向错身方向（方向由相对位置与双方速度解算，不是弹开）：
      //    把预测最近点 cp 投影到我“路径方向”的右侧法向上：
      //    cp 在我右侧(lat>0) → 我向左侧让；cp 在我左侧 → 向右侧让。
      //    近正对(|lat|小)按靠右通行约定；所选侧若被楼群净空封堵则翻到净空更大的一侧。
      const rnX = -pdy, rnY = pdx; // 路径方向的右侧法向（屏幕坐标系）
      const lat = cpx * rnX + cpy * rnY;
      // 几何解算的错身侧：预测最近点在我右侧 → 我向左让；近正对按靠右约定
      let geomSide;
      if (Math.abs(lat) < 9) geomSide = +1;
      else geomSide = lat >= 0 ? -1 : +1;
      // 同一冲突持续期间锁定首次决策的方向（迟滞），避免 cp 过零时左右横跳
      let side = m._commit[j.id] || geomSide;
      m._commit[j.id] = side;
      // 所选侧若被楼群净空封堵，按真实距离翻到净空更大的一侧（并更新承诺）
      const roomR = sideRoom(m, W, routeH, +1);
      const roomL = sideRoom(m, W, routeH, -1);
      if (side === +1 && roomR < 2 && roomL > roomR) { side = -1; m._commit[j.id] = -1; }
      if (side === -1 && roomL < 2 && roomR > roomL) { side = +1; m._commit[j.id] = +1; }
      m.passSide = side;

      // 3) 优先级让行：窄巷等无法错身的空间里，低优先级者减速停下，
      //    并沿承诺的错身侧贴向路缘，把通道让给高优先级者
      const lowerPriority = (m.index || 0) > (j.index || 0);
      let latGain = CFG.mutualGain * (0.35 + 0.65 * dRamp);
      if (lowerPriority && d < CFG.yieldDist && sev > 0.4) {
        m.yielding = true;
        latGain *= 0.2;
        mx += rnX * side * 1.15;
        my += rnY * side * 1.15;
      }
      mx += rnX * side * latGain;
      my += rnY * side * latGain;

      const info = {
        j, d, dca, tca, sev, side, lat, roomR, roomL,
        sideText: side > 0 ? '向右错身' : '向左错身',
        yield: m.yielding
      };
      if (!worst || sev > worst.sev) worst = info;
    }

    if (worst) {
      const w = worst;
      m.mutText =
        `与 ${w.j.name}：相对距 ${w.d.toFixed(0)}u · 速度障碍预测最近 ${w.dca.toFixed(0)}u` +
        `（t=${w.tca.toFixed(1)}s）→ ${w.sideText}${w.yield ? '，我方让行' : ''}`;
    } else {
      m.mutText = '附近无冲突怪兽';
    }
    return { x: mx, y: my, conflict: !!worst, severe: worst ? worst.sev : 0 };
  }

  /* ---------------- 圆 vs 矩形/圆 硬碰撞解算（兜底，保证不穿模） ---------------- */
  function resolveBuildings(m, W) {
    for (let iter = 0; iter < 2; iter++) {
      for (const ob of W.buildings) {
        const info = W.obstacleGap(m.pos, m.r, ob);
        if (info.gap < 0) {
          let nx = info.nx, ny = info.ny, pen;
          if (info.inside) pen = m.r + info.escapePen + 0.6;
          else pen = -info.gap + 0.6;
          m.pos.x += nx * pen;
          m.pos.y += ny * pen;
          const vn = m.vel.x * nx + m.vel.y * ny;
          if (vn < 0) { m.vel.x -= nx * vn; m.vel.y -= ny * vn; }
        }
      }
      m.pos.x = clamp(m.pos.x, m.r + 2, W.W - m.r - 2);
      m.pos.y = clamp(m.pos.y, m.r + 2, W.H - m.r - 2);
    }
  }

  function resolveMonsterPairs(monsters) {
    for (let i = 0; i < monsters.length; i++) {
      for (let k = i + 1; k < monsters.length; k++) {
        const a = monsters[i], b = monsters[k];
        let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
        let d = Math.hypot(dx, dy);
        const minD = a.r + b.r;
        if (d >= minD) continue;
        let nx, ny;
        if (d > 1e-6) { nx = dx / d; ny = dy / d; }
        else { nx = Math.cos(a.heading + Math.PI / 2); ny = Math.sin(a.heading + Math.PI / 2); d = 0; }
        const pen = minD - d + 0.5;
        a.pos.x -= nx * pen / 2; a.pos.y -= ny * pen / 2;
        b.pos.x += nx * pen / 2; b.pos.y += ny * pen / 2;
        // 抵消法向接近速度（仅兜底；主避让是速度几何解算）
        const rvx = b.vel.x - a.vel.x, rvy = b.vel.y - a.vel.y;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          a.vel.x += nx * vn / 2; a.vel.y += ny * vn / 2;
          b.vel.x -= nx * vn / 2; b.vel.y -= ny * vn / 2;
        }
      }
    }
  }

  function decayToStop(m, dt) {
    const rate = CFG.decel;
    m.speed = Math.max(0, m.speed - rate * dt);
    m.vel.x = Math.cos(m.heading) * m.speed;
    m.vel.y = Math.sin(m.heading) * m.speed;
    m.steerAngleDeg = 0;
    m.steerDisp = 0;
    m.wheel = 0;
    m.yawRateDeg = 0;
    m.walkPhase += dt * (m.speed * 0.115);
  }

  /** 航点弦是否被楼群挡住：沿弦采样，按圆与障碍的真实间距判定 */
  function chordBlocked(m, W, tgt) {
    const dx = tgt.x - m.pos.x, dy = tgt.y - m.pos.y;
    const d = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.floor(d / 10));
    for (let i = 2; i <= steps; i++) {
      const q = { x: m.pos.x + dx * (i / steps), y: m.pos.y + dy * (i / steps) };
      const info = W.nearestObstacle(q, m.r + 2, W.buildings);
      if (info && info.gap < 2) return true;
    }
    return false;
  }

  /** 从当前位置到当前航点沿街道网络重规划前缀，保留原路线剩余航点 */
  function replanPrefix(m, W, tgt) {
    const prefix = W.planRoute(m.pos, tgt, m.r);
    const tail = m.path.slice(m.wp + 1);
    m.path = prefix.concat(tail);
    m.wp = 0;
    m.replanCd = CFG.replanCd;
    m.stuckT = 0;
    m.replanned = true;
    return m.path[m.wp];
  }

  /**
   * 纯追踪前视点：在折线所有线段上找离当前位置最近的投影，
   * 再沿折线向前取 lookAhead 距离处的点。被避让带偏后会自动把方向拉回路线，
   * 过弯时前视点平滑切角，不会因某个航点到达半径而卡死。
   */
  function pursuitTarget(m) {
    const path = m.path;
    const L = CFG.lookAhead;
    let best = null;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const pr = World.projectOnSegment(m.pos, a, b);
      if (!best || pr.dist < best.dist) {
        best = { i, dist: pr.dist, q: pr.q, t: pr.t, segLen: Math.hypot(b.x - a.x, b.y - a.y), a, b };
      }
    }
    if (!best) return { x: path[path.length - 1].x, y: path[path.length - 1].y };
    const qToB = (1 - best.t) * best.segLen; // 投影点 → 本段终点
    if (L <= qToB && qToB > 1e-6) {
      const u = L / qToB;
      return { x: best.q.x + (best.b.x - best.q.x) * u, y: best.q.y + (best.b.y - best.q.y) * u };
    }
    let remain = L - qToB;
    for (let i = best.i + 1; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const sl = Math.hypot(b.x - a.x, b.y - a.y);
      if (remain <= sl && sl > 1e-6) {
        const u = remain / sl;
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      }
      remain -= sl;
    }
    return { x: path[path.length - 1].x, y: path[path.length - 1].y };
  }

  /* ---------------- 单怪步进 ---------------- */
  function stepMonster(m, W, mates, dt) {
    m.yielding = false;
    m.replanned = false;
    m.replanCd = Math.max(0, (m.replanCd || 0) - dt);

    // 无路径：到达/待机
    if (!m.path || m.path.length === 0 || m.wp >= m.path.length) {
      m.status = m.arrived === false ? '待机' : '已到达目标';
      m.arrived = true;
      decayToStop(m, dt);
      resolveBuildings(m, W);
      return;
    }
    m.arrived = false;

    const goal = m.path[m.path.length - 1];
    // 到达最终目标
    if (W.dist(m.pos.x, m.pos.y, goal.x, goal.y) < 26) {
      m.path = [];
      m.wp = 0;
      m.status = '已到达目标';
      m.arrived = true;
      decayToStop(m, dt);
      resolveBuildings(m, W);
      return;
    }

    // 纯追踪：沿折线取前方前视点作为方向目标
    let tgt = pursuitTarget(m);

    // 前视弦若穿楼（严重偏离路线时），沿街道网络从当前位置整体重规划
    if (m.replanCd <= 0 && chordBlocked(m, W, tgt)) {
      m.path = W.planRoute(m.pos, goal, m.r);
      m.wp = 0;
      m.replanCd = CFG.replanCd;
      m.stuckT = 0;
      m.replanned = true;
      tgt = pursuitTarget(m);
    }

    const dx = tgt.x - m.pos.x, dy = tgt.y - m.pos.y;
    const dWp = Math.hypot(dx, dy) || 1;
    const pdX = dx / dWp, pdY = dy / dWp;
    const ob = buildingSteer(m, W);
    const mu = mutualSteer(m, mates, W, pdX, pdY);

    // 合成转向向量：路径方向为基准，障碍斥力与互避向量为真实距离驱动的偏置。
    // 两类避让各自限幅：只能在路径方向上做有限角度偏转，不会反向/打转；
    // 互避允许更强的侧向分量，保证路口错身有可见的横向位移。
    const capVec = (x, y, cap) => {
      const mm = Math.hypot(x, y);
      if (mm > cap && mm > 1e-9) return { x: x * cap / mm, y: y * cap / mm };
      return { x, y };
    };
    const obC = capVec(ob.x, ob.y, CFG.obstacleCap);
    const muC = capVec(mu.x, mu.y, CFG.mutualCap);
    const svX = pdX + obC.x + muC.x;
    const svY = pdY + obC.y + muC.y;
    const smag = Math.hypot(svX, svY);
    let desiredH = m.heading;
    if (smag > 0.08) desiredH = Math.atan2(svY, svX);

    // 航向跟踪：以最大角速度平滑逼近合成航向（速率受限，稳定不抖舵）
    const demand = W.wrapRad(desiredH - m.heading);
    m.steerDemandDeg = demand * 180 / Math.PI;
    m.steerHeading = desiredH;
    const hBefore = m.heading;
    m.heading = W.wrapRad(approachAngle(m.heading, desiredH, CFG.turnRate * dt, W.wrapRad));
    const yaw = W.wrapRad(m.heading - hBefore) / Math.max(dt, 1e-4);
    m.yawRateDeg = yaw * 180 / Math.PI;
    // HUD“转向角”：由实际横摆按自行车模型反推等效舵角，随运动实时变化
    const effWheel = Math.atan2(yaw * CFG.wheelBase, Math.max(m.speed, 14));
    m.steerAngleDeg = W.clamp(effWheel * 180 / Math.PI, -62, 62);
    m.wheel = m.steerAngleDeg * Math.PI / 180;
    // 显示用低通：消除速率限幅控制器的单帧跳变，读数仍随转向实时变化
    m.steerDisp = (m.steerDisp === undefined || m.steerDisp === null)
      ? m.steerAngleDeg
      : m.steerDisp + (m.steerAngleDeg - m.steerDisp) * Math.min(1, dt * CFG.steerSmooth);

    // 速度规划：终点减速 + 急弯减速 + 障碍近距刹车 + 互避/让行刹车
    const c = ob.nearest ? ob.nearest.gap : 999;
    m.clearance = c;
    m.nearestName = ob.nearest ? ob.nearest.ob.name : '—';
    const goalDist = W.dist(m.pos.x, m.pos.y, goal.x, goal.y);
    const goalF = W.clamp(goalDist / 80, 0.38, 1);
    const maxYawDeg = CFG.turnRate * 180 / Math.PI;
    const cornerF = 1 - 0.28 * W.clamp(Math.abs(m.yawRateDeg) / maxYawDeg, 0, 1);
    const obsF = c < 26 ? clamp(c / 26, 0.22, 1) : 1;
    let mutF = 1;
    if (m.yielding) mutF = 0.1;
    else if (mu.severe > 0.6 && c < 40) mutF = 0.7;
    const targetSpeed = m.cruise * goalF * cornerF * obsF * mutF;

    // 卡死检测（让行停车不算卡死）：沿网络重新规划整条路线
    if (m.speed < 10 && goalDist > 40 && !m.yielding) {
      m.stuckT = (m.stuckT || 0) + dt;
      if (m.stuckT > 1.4) {
        m.path = W.planRoute(m.pos, goal, m.r);
        m.replanCd = 0.6; m.stuckT = 0; m.replanned = true;
      }
    } else m.stuckT = 0;

    const rate = targetSpeed > m.speed ? CFG.accel : CFG.decel;
    m.speed += clamp(targetSpeed - m.speed, -rate * dt, rate * dt);
    if (m.speed < 0.01) m.speed = 0;

    m.vel.x = Math.cos(m.heading) * m.speed;
    m.vel.y = Math.sin(m.heading) * m.speed;
    m.pos.x += m.vel.x * dt;
    m.pos.y += m.vel.y * dt;
    m.walkPhase += dt * (m.speed * 0.115);

    // 状态读数
    if (m.replanned) m.status = '路径重规划';
    else if (m.yielding) m.status = '让行等待';
    else if (c < CFG.warnClear * 0.62) m.status = '障碍提前转向';
    else if (mu.conflict) m.status = '怪兽互避';
    else if (Math.abs(m.steerAngleDeg) > 14) m.status = '弯道转向';
    else m.status = '沿路径行进';

    resolveBuildings(m, W);
  }

  /** 整帧推进 */
  function stepAll(monsters, W, dtRaw) {
    const dt = Math.min(dtRaw || 1 / 60, CFG.dtMax);
    for (const m of monsters) stepMonster(m, W, monsters, dt);
    // 交替投影怪兽间距约束与建筑碰撞约束，迭代到收敛，保证两类“不穿模”同时成立
    for (let iter = 0; iter < 3; iter++) {
      resolveMonsterPairs(monsters);
      for (const m of monsters) resolveBuildings(m, W);
    }
    // 碰撞解算后的真实间距读数
    for (const m of monsters) {
      const n = W.nearestObstacle(m.pos, m.r, W.buildings);
      m.clearance = n.gap;
      m.nearestName = n.ob.name;
    }
    return dt;
  }

  /** 拖拽放置后立即把怪兽推出障碍（不产生穿模落点） */
  function placeSafely(m, W) {
    resolveBuildings(m, W);
    m.vel.x = 0; m.vel.y = 0;
  }

  return { CFG, stepAll, stepMonster, resolveBuildings, resolveMonsterPairs, placeSafely, approachAngle, pursuitTarget, buildingSteer, mutualSteer, chordBlocked };
});
