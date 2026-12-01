/* monster.js — 可分件关节怪兽：Two.js 拼装的身体/头/角/四关节腿/尾巴 + 选中读数图层 */
(function (root) {
  'use strict';
  const Two = root.Two;
  const World = root.World;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  class Monster {
    constructor(two, layers, spec) {
      // ---- 仿真状态字段（直接被 AI.stepAll 读写） ----
      this.id = spec.id;
      this.name = spec.name;
      this.index = spec.index || 0;
      this.color = spec.color;
      this.accent = spec.accent;
      this.belly = spec.belly || '#ffffff';
      this.horn = spec.horn || '#ffd166';
      this.acc = spec.acc || 'horn';
      this.r = 20;                 // 碰撞包络半径（防穿模）
      this.cruise = spec.cruise || 60;
      this.pos = { x: spec.x, y: spec.y };
      this.vel = { x: 0, y: 0 };
      this.heading = spec.heading || 0;
      this.speed = 0;
      this.walkPhase = Math.random() * Math.PI * 2;
      this.path = spec.path || [];
      this.goal = this.path.length ? this.path[this.path.length - 1] : { x: spec.x, y: spec.y };
      this.wp = 0;
      this.arrived = false;
      this.status = '沿路径行进';
      this.steerAngleDeg = 0;
      this.steerDisp = 0;
      this.steerDemandDeg = 0;
      this.yawRateDeg = 0;
      this.steerHeading = this.heading;
      this.clearance = 999;
      this.nearestName = '—';
      this.mutText = '附近无冲突怪兽';
      this.yielding = false;
      this._commit = {};
      this._routeRef = null;
      this._idOff = Math.random() * 10;
      this.selected = false;
      this.aiming = false;

      this.two = two;
      this.layers = layers;
      this._buildRig();
      this._buildRoute();
      this._buildFx();
    }

    setPath(points) {
      this.path = points || [];
      if (this.path.length) this.goal = this.path[this.path.length - 1];
      this._routeRef = null; // 触发路线重建
    }

    setSelected(v) {
      this.selected = v;
      this.sel.visible = v;
      this.gapG.visible = v;
    }

    dispose() {
      for (const g of [this.root, this.routeG, this.sel, this.gapG, this.goalG]) {
        if (g && g.parent) g.parent.remove(g);
      }
    }

    /* ----------------  rig  ---------------- */
    _line(x1, y1, x2, y2, stroke, lw, cap) {
      const l = new Two.Line(x1, y1, x2, y2);
      l.stroke = stroke; l.linewidth = lw; l.cap = cap || 'round';
      return l;
    }

    _buildRig() {
      const two = this.two;
      this.root = new Two.Group();
      this.root.translation.set(this.pos.x, this.pos.y);
      this.layers.monster.add(this.root);

      // 地面阴影（随根组，近似贴地）
      this.shadow = new Two.Ellipse(1, 4, 15.5, 11);
      this.shadow.fill = 'rgba(30,26,20,0.20)';
      this.shadow.stroke = 'none';
      this.root.add(this.shadow);

      // 身体组（含背部斑点）
      this.bodyG = new Two.Group();
      this.root.add(this.bodyG);
      this.body = new Two.Ellipse(0, 0, 13, 10.5);
      this.body.fill = this.color; this.body.stroke = this.accent; this.body.linewidth = 2;
      this.bodyG.add(this.body);
      for (const sx of [-6.5, -1, 4.5]) {
        const spot = new Two.Circle(sx, 0, 2.3);
        spot.fill = this.accent; spot.stroke = 'none'; spot.opacity = 0.85;
        this.bodyG.add(spot);
      }
      const belly = new Two.Ellipse(-1.5, 0, 7.5, 5.6);
      belly.fill = this.belly; belly.stroke = 'none'; belly.opacity = 0.5;
      this.bodyG.add(belly);

      // 尾巴（带关节摆动）
      this.tailG = new Two.Group();
      this.tailG.translation.set(-11, 0);
      this.tailG.add(this._line(0, 0, -9, 0, this.accent, 4.2));
      const tailTip = new Two.Circle(-9.5, 0, 2.8);
      tailTip.fill = this.color; tailTip.stroke = this.accent; tailTip.linewidth = 1.6;
      this.tailG.add(tailTip);
      this.root.add(this.tailG);

      // 四条带膝/髋双关节的腿（对角相位 = 小跑步态）
      this.legs = [];
      const legDefs = [
        { ax: 7, ay: -9, phase: 0, base: -Math.PI / 2 },   // 前左
        { ax: -7, ay: 9, phase: 0, base: Math.PI / 2 },    // 后右
        { ax: 7, ay: 9, phase: Math.PI, base: Math.PI / 2 },// 前右
        { ax: -7, ay: -9, phase: Math.PI, base: -Math.PI / 2 } // 后左
      ];
      for (const d of legDefs) {
        const hip = new Two.Group();
        hip.translation.set(d.ax, d.ay);
        const thigh = this._line(0, 0, 7, 0, this.accent, 5.2);
        const knee = new Two.Group();
        knee.translation.set(7, 0);
        const shin = this._line(0, 0, 6, 0, this.accent, 4.2);
        const foot = new Two.Circle(6.2, 0, 3.2);
        foot.fill = this.accent; foot.stroke = 'none';
        knee.add(shin, foot);
        hip.add(thigh, knee);
        this.root.add(hip);
        this.legs.push({ hip, knee, phase: d.phase, base: d.base });
      }

      // 头组（朝前 +x）
      this.headG = new Two.Group();
      this.headG.translation.set(11.5, 0);
      this.root.add(this.headG);
      this.head = new Two.Circle(0, 0, 8.7);
      this.head.fill = this.color; this.head.stroke = this.accent; this.head.linewidth = 2;
      this.headG.add(this.head);
      // 眼睛（朝向 +x）
      for (const ey of [-3.5, 3.5]) {
        const white = new Two.Circle(3.2, ey, 2.7);
        white.fill = '#ffffff'; white.stroke = 'none';
        const pupil = new Two.Circle(4.5, ey, 1.35);
        pupil.fill = '#1b2230'; pupil.stroke = 'none';
        const glint = new Two.Circle(4.9, ey - 0.5, 0.5);
        glint.fill = '#ffffff'; glint.stroke = 'none';
        this.headG.add(white, pupil, glint);
      }
      // 分件头饰：角 / 嫩芽 / 天线
      if (this.acc === 'sprout') {
        this.headG.add(this._line(2, 0, 7, 0, this.accent, 2.2));
        const leafL = new Two.Ellipse(8.5, -3, 3.4, 1.7);
        leafL.fill = '#5aa84f'; leafL.stroke = this.accent; leafL.linewidth = 1; leafL.rotation = -0.6;
        const leafR = new Two.Ellipse(8.5, 3, 3.4, 1.7);
        leafR.fill = '#6fc263'; leafR.stroke = this.accent; leafR.linewidth = 1; leafR.rotation = 0.6;
        this.headG.add(leafL, leafR);
      } else if (this.acc === 'antenna') {
        this.headG.add(this._line(1, -2, 5, -8, this.accent, 2.2));
        const ball = new Two.Circle(5.4, -9, 2.6);
        ball.fill = '#ffe08a'; ball.stroke = this.accent; ball.linewidth = 1.2;
        this.headG.add(ball);
        this.headG.add(this._line(1, 2, 5, 8, this.accent, 2.2));
        const ball2 = new Two.Circle(5.4, 9, 2.2);
        ball2.fill = '#ffd166'; ball2.stroke = this.accent; ball2.linewidth = 1.2;
        this.headG.add(ball2);
      } else {
        const big = this.acc === 'horn2' ? 1.25 : 1;
        this.headG.add(this._line(1.5, -5, 6 * big + 2, -9 * big, this.horn, 3.6));
        this.headG.add(this._line(1.5, 5, 6 * big + 2, 9 * big, this.horn, 3.6));
        const tip1 = new Two.Circle(6 * big + 2, -9 * big, 2.1 * big);
        tip1.fill = this.horn; tip1.stroke = 'none';
        const tip2 = new Two.Circle(6 * big + 2, 9 * big, 2.1 * big);
        tip2.fill = this.horn; tip2.stroke = 'none';
        this.headG.add(tip1, tip2);
      }

      // 目标旗标（始终显示在最终目标点）
      this.goalG = new Two.Group();
      this.layers.route.add(this.goalG);
      this.goalRing = new Two.Circle(0, 0, 9);
      this.goalRing.fill = this.color;
      this.goalRing.stroke = '#ffffff'; this.goalRing.linewidth = 1.8; this.goalRing.opacity = 0.9;
      this.goalDot = new Two.Circle(0, 0, 2.6);
      this.goalDot.fill = '#ffffff'; this.goalDot.stroke = 'none';
      this.goalG.add(this.goalRing, this.goalDot);
    }

    /* ---------------- 路径虚线 ---------------- */
    _buildRoute() {
      this.routeG = new Two.Group();
      this.layers.route.add(this.routeG);
      this._rebuildRoute();
    }

    _rebuildRoute() {
      while (this.routeG.children.length) this.routeG.remove(this.routeG.children[0]);
      const pts = this.path;
      if (!pts || pts.length < 2) { this._routeRef = this.path; return; }
      const dash = 12, gap = 10;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.01) continue;
        const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
        for (let d = 0; d < len; d += dash + gap) {
          const e = Math.min(d + dash, len);
          const ln = new Two.Line(a.x + ux * d, a.y + uy * d, a.x + ux * e, a.y + uy * e);
          ln.stroke = this.color; ln.linewidth = 2.6; ln.opacity = 0.5; ln.cap = 'round';
          this.routeG.add(ln);
        }
      }
      this._routeRef = this.path;
    }

    /* ---------------- 选中读数图层 ---------------- */
    _buildFx() {
      // 选中光环 + 航向/转向箭头（随怪兽位置平移）
      this.sel = new Two.Group();
      this.sel.visible = false;
      this.layers.fx.add(this.sel);
      this.selRing = new Two.Circle(0, 0, 26);
      this.selRing.fill = 'none';
      this.selRing.stroke = '#ffc857';
      this.selRing.linewidth = 2.2;
      this.selRing.dashes = [8, 6];
      this.sel.add(this.selRing);

      this.headArrowG = new Two.Group();
      this.headArrowG.add(this._line(6, 0, 30, 0, 'rgba(255,255,255,0.92)', 2.6));
      this.headArrowG.add(this._line(30, 0, 22, -5, 'rgba(255,255,255,0.92)', 2.6));
      this.headArrowG.add(this._line(30, 0, 22, 5, 'rgba(255,255,255,0.92)', 2.6));
      this.sel.add(this.headArrowG);

      this.steerArrowG = new Two.Group();
      this.steerArrowG.add(this._line(8, 0, 24, 0, '#54e08a', 3.2));
      this.steerArrowG.add(this._line(24, 0, 17, -4.6, '#54e08a', 3.2));
      this.steerArrowG.add(this._line(24, 0, 17, 4.6, '#54e08a', 3.2));
      this.sel.add(this.steerArrowG);

      // 到最近障碍的连线 + 端点 + 数值（世界坐标）
      this.gapG = new Two.Group();
      this.gapG.visible = false;
      this.layers.fx.add(this.gapG);
      this.gapLine = new Two.Line(0, 0, 0, 0);
      this.gapLine.stroke = '#ff8a5c'; this.gapLine.linewidth = 1.8; this.gapLine.opacity = 0.95;
      this.gapDot = new Two.Circle(0, 0, 3.4);
      this.gapDot.fill = '#ff5d3d'; this.gapDot.stroke = '#ffffff'; this.gapDot.linewidth = 1.2;
      this.gapBg = new Two.Ellipse(0, 0, 28, 12.5);
      this.gapBg.fill = 'rgba(13,16,23,0.82)'; this.gapBg.stroke = 'none';
      this.gapText = new Two.Text('', 0, 0, { size: 14, family: '"Segoe UI","Microsoft YaHei",sans-serif', weight: '700', fill: '#ffd9c8' });
      this.gapText.alignment = 'center';
      this.gapText.baseline = 'middle';
      this.gapG.add(this.gapLine, this.gapDot, this.gapBg, this.gapText);
    }

    /* ---------------- 每帧同步 ---------------- */
    syncVisual(dt, t) {
      // 路线在 setPath / AI 重规划替换引用后重建
      if (this._routeRef !== this.path) this._rebuildRoute();

      this.root.translation.set(this.pos.x, this.pos.y);
      this.root.rotation = this.heading;

      const amp = clamp(this.speed / this.cruise, 0, 1);
      // 四腿小跑步态（phase 由 AI 按速度推进）
      for (const leg of this.legs) {
        const ph = this.walkPhase + leg.phase;
        leg.hip.rotation = leg.base + Math.sin(ph) * 0.55 * (0.3 + 0.7 * amp);
        leg.knee.rotation = Math.max(0, Math.sin(ph + 1.25)) * 0.95 * (0.25 + 0.75 * amp);
      }
      this.bodyG.rotation = Math.sin(this.walkPhase * 2) * 0.05 * amp;
      this.body.scale = 1 + Math.sin(t * 2.1 + this._idOff) * 0.012 * (1 - amp * 0.5);
      this.headG.rotation = Math.sin(t * 1.7 + this._idOff) * 0.07 + Math.sin(this.walkPhase * 2) * 0.05 * amp;
      this.tailG.rotation = Math.sin(t * 3.1 + this._idOff) * 0.28 + Math.sin(this.walkPhase) * 0.22 * amp;

      // 目标旗标脉冲
      const g = this.goal;
      this.goalG.translation.set(g.x, g.y);
      const pulse = 1 + 0.12 * Math.sin(t * 4 + this._idOff);
      this.goalRing.radius = 9 * pulse;
      this.goalRing.opacity = this.arrived ? 0.55 : 0.9;

      if (this.selected) {
        this.sel.translation.set(this.pos.x, this.pos.y);
        this.selRing.radius = 26 + 1.6 * Math.sin(t * 5);
        this.selRing.rotation = t * 0.6;
        this.headArrowG.rotation = this.heading;
        this.steerArrowG.rotation = (this.steerHeading !== undefined ? this.steerHeading : this.heading);
        this.steerArrowG.opacity = 0.55 + 0.45 * Math.min(1, Math.abs(this.steerDisp) / 30);

        // 最近障碍真实连线
        const n = World.nearestObstacle(this.pos, this.r, World.buildings);
        if (n) {
          const q = n.q;
          this.gapLine.vertices[0].x = this.pos.x; this.gapLine.vertices[0].y = this.pos.y;
          this.gapLine.vertices[1].x = q.x; this.gapLine.vertices[1].y = q.y;
          this.gapDot.translation.set(q.x, q.y);
          // 标签沿连线法向偏移，配深色药丸底，避免压住怪兽/连线
          const dx = q.x - this.pos.x, dy = q.y - this.pos.y;
          const dl = Math.hypot(dx, dy) || 1;
          const nx = -dy / dl, ny = dx / dl;
          let lx = (this.pos.x + q.x) / 2 + nx * 16;
          let ly = (this.pos.y + q.y) / 2 + ny * 16;
          if (Math.hypot(lx - this.pos.x, ly - this.pos.y) < 32) { lx = q.x + nx * 16; ly = q.y + ny * 16; }
          this.gapBg.translation.set(lx, ly);
          this.gapText.translation.set(lx, ly + 0.5);
          const gap = Math.max(0, n.gap);
          this.gapText.value = `${gap.toFixed(1)}u`;
          this.gapLine.stroke = gap < 18 ? '#ff5d3d' : '#ffb347';
          this.gapDot.fill = gap < 18 ? '#ff5d3d' : '#ffb347';
        }
      }
    }
  }

  root.Monster = Monster;
})(typeof window !== 'undefined' ? window : globalThis);
