/* app.js — Two.js 场景搭建、拖拽目标、HUD 读数、演练编排与主循环 */
(function () {
  'use strict';
  const W = World.W, H = World.H;
  const $ = (id) => document.getElementById(id);

  /* ---------------- Two.js 初始化 ---------------- */
  const stage = $('stage');
  const two = new Two({
    type: Two.Types.canvas,
    width: W, height: H,
    ratio: Math.min(window.devicePixelRatio || 1, 2),
    autostart: false
  });
  two.appendTo(stage);
  const canvas = two.renderer.domElement;

  const L = {};
  ['ground', 'sidewalk', 'road', 'mark', 'building', 'lamp', 'route', 'monster', 'fx']
    .forEach((name) => {
      const g = new Two.Group();
      L[name] = g;
      if (typeof two.add === 'function') two.add(g); else two.scene.add(g);
    });

  const lampGlows = [];

  /* ---------------- 静态沙盘 ---------------- */
  function rect(layer, cx, cy, w, h, fill, stroke, lw, opacity) {
    const r = new Two.Rectangle(cx, cy, w, h);
    r.fill = fill;
    if (stroke) { r.stroke = stroke; r.linewidth = lw || 1; } else r.stroke = 'none';
    if (opacity !== undefined) r.opacity = opacity;
    layer.add(r);
    return r;
  }
  function line(layer, x1, y1, x2, y2, color, lw, cap, opacity) {
    const l = new Two.Line(x1, y1, x2, y2);
    l.stroke = color; l.linewidth = lw; l.cap = cap || 'round';
    if (opacity !== undefined) l.opacity = opacity;
    layer.add(l);
    return l;
  }
  function dashLine(layer, x1, y1, x2, y2, dash, gap, color, lw, opacity) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const b = Math.min(d + dash, len);
      line(layer, x1 + ux * d, y1 + uy * d, x1 + ux * b, y1 + uy * b, color, lw, 'butt', opacity);
    }
  }
  function arrowMark(layer, x, y, angle, color) {
    const g = new Two.Group();
    g.translation.set(x, y); g.rotation = angle;
    line(g, -11, 0, 9, 0, color, 2.6);
    line(g, 9, 0, 1, -5, color, 2.6);
    line(g, 9, 0, 1, 5, color, 2.6);
    layer.add(g);
  }
  function addDashedPolyline(group, pts, color, lw, opacity, dash, gap) {
    dash = dash || 14; gap = gap || 10;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.01) continue;
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      for (let d = 0; d < len; d += dash + gap) {
        const e = Math.min(d + dash, len);
        const ln = new Two.Line(a.x + ux * d, a.y + uy * d, a.x + ux * e, a.y + uy * e);
        ln.stroke = color; ln.linewidth = lw; ln.opacity = opacity; ln.cap = 'round';
        group.add(ln);
      }
    }
  }
  function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  function buildStaticScene() {
    // 沙盘底板（模型板质感）
    rect(L.ground, W / 2, H / 2, W, H, '#d9d2c2');
    // 底板内缘阴影框
    rect(L.ground, W / 2, H / 2, W - 8, H - 8, 'none', 'rgba(90,74,52,0.35)', 3);

    // 人行道（外扩带）
    for (const s of World.sidewalks)
      rect(L.sidewalk, s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, '#c2b9a5', '#a99f8a', 1.5);
    // 沥青道路
    for (const r of World.roads)
      rect(L.road, r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, '#404653', '#333947', 1.5);

    // 车道虚线
    const center = 'rgba(238,232,214,0.5)';
    dashLine(L.mark, 60, 430, 556, 430, 16, 14, center, 3);
    dashLine(L.mark, 724, 430, 1220, 430, 16, 14, center, 3);
    dashLine(L.mark, 640, 60, 640, 360, 16, 14, center, 3);
    dashLine(L.mark, 640, 500, 640, 740, 16, 14, center, 3);
    dashLine(L.mark, 170, 100, 170, 700, 14, 13, 'rgba(238,232,214,0.38)', 2.6);
    dashLine(L.mark, 212, 254, 580, 254, 10, 11, 'rgba(255,214,140,0.5)', 2.2);

    // 十字路口斑马线
    const zebra = 'rgba(255,255,255,0.72)';
    for (const cx of [558, 722]) for (let i = 0; i < 4; i++)
      line(L.mark, cx - 12 + i * 8, 379, cx - 12 + i * 8, 481, zebra, 5, 'butt');
    for (const cy of [356, 504]) for (let i = 0; i < 4; i++)
      line(L.mark, 589, cy - 12 + i * 8, 691, cy - 12 + i * 8, zebra, 5, 'butt');

    // 方向箭头
    arrowMark(L.mark, 1000, 404, 0, 'rgba(255,255,255,0.5)');
    arrowMark(L.mark, 300, 456, Math.PI, 'rgba(255,255,255,0.5)');
    arrowMark(L.mark, 612, 200, Math.PI / 2, 'rgba(255,255,255,0.45)');
    arrowMark(L.mark, 668, 610, -Math.PI / 2, 'rgba(255,255,255,0.45)');

    // 楼群：阴影 + 侧墙厚度 + 屋顶 + 屋顶设备 + 招牌字
    const labels = {
      b01: '红砖仓库', b02: '青灰公寓', b03: '巷口咖啡', b04: '旧书店', b05: '西塔',
      b07: '绿顶写字楼', b08: '赭石商厦', b09: '面包房', b10: '蓝调琴行', b11: '东阁',
      b13: '南仓甲', b14: '南仓乙', b17: '南楼甲', b18: '南楼乙', b20: '杂货铺'
    };
    for (const b of World.buildings) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      rect(L.building, cx + 6, cy + 8, b.w, b.h, 'rgba(46,36,26,0.22)');          // 投影
      rect(L.building, cx + 2.5, cy + 3.5, b.w, b.h, World.shade(b.color, -34)); // 厚度侧墙
      rect(L.building, cx, cy, b.w, b.h, b.color, World.shade(b.color, -28), 1.6); // 屋顶
      const h = hashStr(b.id);
      const units = 1 + (h % 2);
      for (let i = 0; i < units; i++) {
        const uw = 14 + (h >> (i + 2)) % 18, uh = 10 + (h >> (i + 4)) % 12;
        const ux = b.x + 12 + ((h >> (i + 1)) % Math.max(1, b.w - uw - 24));
        const uy = b.y + 12 + ((h >> (i + 3)) % Math.max(1, b.h - uh - 24));
        rect(L.building, ux + uw / 2, uy + uh / 2, uw, uh, 'rgba(0,0,0,0.16)', 'rgba(255,255,255,0.18)', 1);
        rect(L.building, ux + uw / 2 - 2, uy + uh / 2 - 2, uw * 0.5, uh * 0.5, 'rgba(255,255,255,0.10)');
      }
      if (labels[b.id] && b.w >= 90) {
        const txt = new Two.Text(labels[b.id], cx, cy + (b.h < 60 ? 0 : -b.h * 0.12), {
          size: b.w > 150 ? 17 : 14,
          family: '"PingFang SC","Microsoft YaHei",sans-serif',
          weight: '700', fill: 'rgba(255,255,255,0.62)'
        });
        txt.alignment = 'center'; txt.baseline = 'middle';
        L.building.add(txt);
      }
    }

    // 路灯：地面光晕 + 灯杆 + 灯头
    World.lamps.forEach((p, i) => {
      const g = new Two.Group();
      const o1 = new Two.Circle(p.x, p.y, 30); o1.fill = '#ffce7a'; o1.stroke = 'none'; o1.opacity = 0.05;
      const o2 = new Two.Circle(p.x, p.y, 20); o2.fill = '#ffce7a'; o2.stroke = 'none'; o2.opacity = 0.09;
      const o3 = new Two.Circle(p.x, p.y, 11); o3.fill = '#ffd98f'; o3.stroke = 'none'; o3.opacity = 0.16;
      const pole = new Two.Circle(p.x, p.y, 3.6); pole.fill = '#2b2f3a'; pole.stroke = 'rgba(255,255,255,0.25)'; pole.linewidth = 1;
      const head = new Two.Circle(p.x, p.y, 2.5); head.fill = '#ffe9a8'; head.stroke = 'none';
      g.add(o1, o2, o3, pole, head);
      L.lamp.add(g);
      lampGlows.push({ o1, o2, phase: i * 1.7 });
    });
  }
  buildStaticScene();

  /* ---------------- 怪兽编组与卡片 ---------------- */
  const chipsEl = $('chips');
  let monsters = [];
  let selected = null;
  let paused = false;

  function pathFromIds(ids) { return World.smoothPath(World.nodePoints(ids), 24); }
  function headingOf(path) {
    if (!path || path.length < 2) return 0;
    return Math.atan2(path[1].y - path[0].y, path[1].x - path[0].x);
  }

  function defaultSpecs() {
    return [
      { id: 'm1', name: '蓝砣', index: 0, color: '#4fa3e3', accent: '#2b6ca3', belly: '#d6ecff', horn: '#ffd166', acc: 'horn', cruise: 58,
        x: World.nodes.nW_N.x, y: World.nodes.nW_N.y, path: pathFromIds(World.presetRoutes.m1) },
      { id: 'm2', name: '橙角', index: 1, color: '#f4a259', accent: '#c96f2e', belly: '#ffe6cc', horn: '#ffe08a', acc: 'horn2', cruise: 62,
        x: World.nodes.nH_END.x, y: World.nodes.nH_END.y, path: pathFromIds(World.presetRoutes.m2) },
      { id: 'm3', name: '绿芽', index: 2, color: '#7cc576', accent: '#4a8c3f', belly: '#e2f6dc', acc: 'sprout', cruise: 55,
        x: World.nodes.nV_N.x, y: World.nodes.nV_N.y, path: pathFromIds(World.presetRoutes.m3) },
      { id: 'm4', name: '紫豆', index: 3, color: '#b18ae0', accent: '#7a52b8', belly: '#efe2ff', horn: '#e6d4ff', acc: 'antenna', cruise: 60,
        x: World.nodes.nW_H.x, y: World.nodes.nW_H.y, path: pathFromIds(World.presetRoutes.m4) }
    ].map((s) => Object.assign(s, { heading: headingOf(s.path) }));
  }
  function crossSpecs() {
    return [
      { id: 'blue', name: '蓝砣', index: 0, color: '#4fa3e3', accent: '#2b6ca3', belly: '#d6ecff', horn: '#ffd166', acc: 'horn', cruise: 64,
        x: 330, y: 430, heading: 0, path: World.smoothPath([{ x: 640, y: 430 }, { x: 900, y: 430 }, { x: 1180, y: 430 }]) },
      { id: 'orange', name: '橙角', index: 1, color: '#f4a259', accent: '#c96f2e', belly: '#ffe6cc', horn: '#ffe08a', acc: 'horn2', cruise: 64,
        x: 640, y: 168, heading: Math.PI / 2, path: World.smoothPath([{ x: 640, y: 430 }, { x: 640, y: 690 }]) }
    ];
  }
  function alleySpecs() {
    return [
      { id: 'blue', name: '蓝砣', index: 0, color: '#4fa3e3', accent: '#2b6ca3', belly: '#d6ecff', horn: '#ffd166', acc: 'horn', cruise: 58,
        x: 212, y: 254, heading: 0, path: World.smoothPath([{ x: 396, y: 254 }, { x: 640, y: 254 }, { x: 640, y: 430 }]) },
      { id: 'purple', name: '紫豆', index: 2, color: '#b18ae0', accent: '#7a52b8', belly: '#efe2ff', horn: '#e6d4ff', acc: 'antenna', cruise: 58,
        x: 588, y: 254, heading: Math.PI, path: World.smoothPath([{ x: 396, y: 254 }, { x: 170, y: 254 }]) }
    ];
  }

  function buildChips() {
    chipsEl.innerHTML = '';
    for (const m of monsters) {
      const btn = document.createElement('button');
      btn.className = 'chip';
      btn.innerHTML = `<span class="dot" style="background:${m.color}"></span>
        <span style="min-width:0"><span class="nm" style="display:block">${m.name}</span>
        <span class="st">${m.status}</span></span>`;
      btn.addEventListener('click', () => selectMonster(m));
      m.chip = btn;
      chipsEl.appendChild(btn);
    }
  }

  function loadMonsters(specs) {
    for (const m of monsters) m.dispose();
    monsters = specs.map((s) => new Monster(two, L, s));
    buildChips();
    selectMonster(monsters[0] || null);
    clearAim();
  }

  function selectMonster(m) {
    selected = m;
    for (const mm of monsters) {
      mm.setSelected(mm === m);
      if (mm.chip) mm.chip.classList.toggle('active', mm === m);
    }
  }

  /* ---------------- 拖拽设定目标点 ---------------- */
  const aimG = new Two.Group();
  aimG.visible = false;
  L.fx.add(aimG);
  let drag = null;
  let toastTimer = null;

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function toWorld(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width * W,
      y: (e.clientY - r.top) / r.height * H
    };
  }
  function pickMonster(p) {
    for (let i = monsters.length - 1; i >= 0; i--) {
      const m = monsters[i];
      if (Math.hypot(p.x - m.pos.x, p.y - m.pos.y) <= 27) return m;
    }
    return null;
  }
  function clearAim() {
    aimG.visible = false;
    while (aimG.children.length) aimG.remove(aimG.children[0]);
  }
  function renderAim(m, p) {
    const s = World.sanitizeGoal(p, m.r);
    const goal = s.p;
    const pts = World.planRoute(m.pos, goal, m.r);
    while (aimG.children.length) aimG.remove(aimG.children[0]);
    addDashedPolyline(aimG, pts, m.color, 3, 0.9, 14, 10);
    const ring = new Two.Circle(goal.x, goal.y, 11);
    ring.fill = 'none'; ring.stroke = '#ffffff'; ring.linewidth = 2.4;
    const ring2 = new Two.Circle(goal.x, goal.y, 11);
    ring2.fill = 'none'; ring2.stroke = m.color; ring2.linewidth = 1.6; ring2.dashes = [5, 4];
    const dot = new Two.Circle(goal.x, goal.y, 3.6);
    dot.fill = m.color; dot.stroke = '#fff'; dot.linewidth = 1.4;
    aimG.add(ring, ring2, dot);
    aimG.visible = true;
    return { goal, snapped: s.snapped };
  }

  canvas.addEventListener('pointerdown', (e) => {
    const p = toWorld(e);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    const hit = pickMonster(p);
    if (hit) {
      selectMonster(hit);
      drag = { m: hit, id: e.pointerId, x0: p.x, y0: p.y, p, moved: false };
      hit.aiming = true;
    } else {
      selectMonster(null);
      drag = { m: null, id: e.pointerId };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const p = toWorld(e);
    drag.p = p;
    if (drag.m && Math.hypot(p.x - drag.x0, p.y - drag.y0) > 7) drag.moved = true;
    if (drag.m && drag.moved) drag.aim = renderAim(drag.m, p);
  });
  function endDrag(e) {
    if (!drag || (e && drag.id !== e.pointerId)) return;
    if (drag.m) {
      drag.m.aiming = false;
      if (drag.moved && drag.p) {
        const s = World.sanitizeGoal(drag.p, drag.m.r);
        drag.m.setPath(World.planRoute(drag.m.pos, s.p, drag.m.r));
        showToast(`已把目标点交给 ${drag.m.name}：它将沿街道网络前往（${s.snapped ? '目标已吸附到安全路面' : '目标点合法'}）`);
      }
    }
    clearAim();
    drag = null;
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  /* ---------------- 控制按钮 ---------------- */
  $('btnPause').addEventListener('click', () => {
    paused = !paused;
    $('btnPause').textContent = paused ? '▶ 继续' : '⏸ 暂停';
    showToast(paused ? '已暂停：读数与关节冻结' : '继续运行');
  });
  $('btnReset').addEventListener('click', () => {
    paused = false; $('btnPause').textContent = '⏸ 暂停';
    loadMonsters(defaultSpecs());
    showToast('场景已重置：四只怪兽恢复预置巡游路线（含窄巷与路口）');
  });
  $('btnCross').addEventListener('click', () => {
    paused = false; $('btnPause').textContent = '⏸ 暂停';
    loadMonsters(crossSpecs());
    showToast('路口错身演练：蓝砣自西向东、橙角自北向南——观察速度障碍如何解算避让方向');
  });
  $('btnAlley').addEventListener('click', () => {
    paused = false; $('btnPause').textContent = '⏸ 暂停';
    loadMonsters(alleySpecs());
    showToast('窄巷会车演练：窄巷净宽仅 56u，紫豆按优先级让行，蓝砣贴距通过');
  });

  /* ---------------- HUD 实时读数 ---------------- */
  function updateHUD() {
    const m = selected;
    for (const mm of monsters) {
      if (mm.chip) {
        const st = mm.chip.querySelector('.st');
        if (st) st.textContent = mm.status + (mm.yielding ? '·让行' : '');
      }
    }
    $('stageBadge').textContent = paused ? '⏸ 已暂停' : `模拟运行中 · ${monsters.length} 只怪兽 · Two.js 画布`;
    if (!m) {
      $('hud-title').textContent = '实时读数 · 未选择';
      $('hud-status').textContent = '—';
      $('hud-gap').textContent = '--';
      $('hud-nearest').textContent = '最近障碍：—';
      $('hud-gapbar').style.width = '0%';
      $('hud-steer').textContent = '0';
      $('hud-steer-dir').textContent = '直行';
      $('hud-steer-dir').style.color = 'var(--dim)';
      $('hud-yaw').textContent = '航向 0° · 角速度 0°/s';
      $('hud-speed').textContent = '0';
      $('hud-mut').textContent = '点击沙盘上的怪兽或左侧卡片进行选择';
      return;
    }
    $('hud-title').textContent = `实时读数 · ${m.name}（${m.id}）`;
    $('hud-status').textContent = m.status;
    const gap = Math.max(0, m.clearance);
    $('hud-gap').textContent = gap.toFixed(1);
    $('hud-nearest').textContent = `最近障碍：${m.nearestName} · 净距约 ${(gap * World.UNIT_CM / 100).toFixed(2)} m`;
    $('hud-gapbar').style.width = `${Math.max(3, Math.min(100, gap / 55 * 100))}%`;
    const steer = m.steerDisp !== undefined ? m.steerDisp : m.steerAngleDeg;
    $('hud-steer').textContent = (steer >= 0 ? '+' : '') + steer.toFixed(0);
    const dir = $('hud-steer-dir');
    if (steer > 5) { dir.textContent = '右转'; dir.style.color = 'var(--good)'; }
    else if (steer < -5) { dir.textContent = '左转'; dir.style.color = '#7db4ff'; }
    else { dir.textContent = '直行'; dir.style.color = 'var(--dim)'; }
    const hd = ((m.heading * 180 / Math.PI) % 360 + 360) % 360;
    $('hud-yaw').textContent = `航向 ${hd.toFixed(0)}° · 角速度 ${m.yawRateDeg.toFixed(0)}°/s`;
    $('hud-speed').textContent = m.speed.toFixed(0);
    $('hud-mut').textContent = m.mutText;
  }

  /* ---------------- 主循环 ---------------- */
  loadMonsters(defaultSpecs());
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    dt = Math.min(dt, 0.05);
    if (!paused) AI.stepAll(monsters, World, dt);
    const t = now / 1000;
    for (const m of monsters) m.syncVisual(dt, t);
    for (const gl of lampGlows) {
      const p = 0.5 + 0.5 * Math.sin(t * 2.2 + gl.phase);
      gl.o1.opacity = 0.045 + 0.02 * p;
      gl.o2.opacity = 0.08 + 0.03 * p;
    }
    updateHUD();
    two.update();
  }
  requestAnimationFrame(frame);

  // 便于自动化/调试访问
  window.__scene = { get monsters() { return monsters; }, get selected() { return selected; }, World, AI };
})();
