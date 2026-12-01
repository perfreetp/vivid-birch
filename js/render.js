/*
 * MECHA_RENDER — builds the Pixi scene inside a pixi-viewport Viewport and
 * synchronises every display object from MECHA_KIN.evaluate(u) each frame.
 * All motion here is a rendering of solved kinematics; nothing is scripted.
 */
(function (root) {
  'use strict';
  const MK = root.MECHA_KIN;
  const D = root.MECHA_DRAW;
  const { clamp, lerp } = MK;

  function createMechaScene(opts) {
    const { PIXI, viewport, events, canvas, model, handlers } = opts;
    const TAU = MK.TAU;

    const world = new PIXI.Container();
    viewport.addChild(world);

    const addG = (parent) => { const g = new PIXI.Graphics(); parent.addChild(g); g.eventMode = 'none'; return g; };

    /* ---------------- static layers ---------------- */
    const bgG = addG(world);
    D.drawBackground(bgG, model.WORLD);
    const frameG = addG(world);
    D.drawSkeleton(frameG);
    const railG = addG(world);
    D.drawLeverRail(railG, model.LEVER);

    const labelLayer = new PIXI.Container(); labelLayer.eventMode = 'none'; world.addChild(labelLayer);

    /* ---------------- gear assemblies ---------------- */
    const gearViews = model.gears.map((g, i) => {
      const rootC = new PIXI.Container();
      rootC.position.set(g.center.x, g.center.y);
      const spin = new PIXI.Container();
      rootC.addChild(spin);

      const stage = model.stages.find((s) => s.gearIndex === i);
      if (stage) {
        const camG = new PIXI.Graphics(); camG.eventMode = 'none'; spin.addChild(camG);
        D.drawCam(camG, stage);
      }
      const gearG = new PIXI.Graphics(); gearG.eventMode = 'none'; spin.addChild(gearG);
      D.drawGear(gearG, g, i % 2 === 0 ? 'brass' : 'steel');

      world.addChild(rootC);

      // selection / click target: the gear teeth + hub
      rootC.eventMode = 'static';
      rootC.cursor = 'pointer';
      rootC.hitArea = new PIXI.Circle(0, 0, g.rOuter + 20);

      let down = null;
      rootC.on('pointerdown', (e) => {
        down = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY };
      });
      rootC.on('pointerup', (e) => {
        if (down && Math.hypot(e.nativeEvent.clientX - down.x, e.nativeEvent.clientY - down.y) < 10) {
          handlers.onSelectGear && handlers.onSelectGear(i);
        }
        down = null;
      });
      rootC.on('pointercancel', () => { down = null; });

      // name label with backing
      const label = makeLabel(
        labelLayer,
        `G${i} · ${g.z}齿${i === 0 ? ' · 输入' : ''}`,
        g.center.x, g.center.y - g.rOuter - 40,
        i === 0 ? '#ffd98a' : '#cfe0ff', 18
      );
      return { root: rootC, spin, gear: g, stage, label };
    });

    /* ---------------- fixed follower guide rails ---------------- */
    const guideG = addG(world);
    for (const s of model.stages) {
      const C0 = s.C0, a = s.a, Y = s.Y;
      const pA = { x: C0.x - 26 * a.x, y: C0.y - 26 * a.y };
      const pB = { x: C0.x + (Y + 30) * a.x, y: C0.y + (Y + 30) * a.y };
      D.line(guideG, pA.x, pA.y, pB.x, pB.y, 26, 0x10182c, 0.95);
      D.line(guideG, pA.x, pA.y, pB.x, pB.y, 17, 0x2b3654, 1);
      D.line(guideG, pA.x, pA.y, pB.x, pB.y, 7, 0x070b16, 1);
      for (const p of [pA, pB]) D.rrect(guideG, p.x - 11, p.y - 11, 22, 22, 6, 0x39455f, 1, 0x8aa4d8, 2);
    }

    /* ---------------- rods (redrawn per frame) ---------------- */
    const inputRodG = addG(world);
    const stageRodGs = model.stages.map(() => addG(world));
    const latchGs = model.stages.map(() => addG(world));

    /* ---------------- armour panels ---------------- */
    const panelViews = model.stages.map((s) => {
      const cont = new PIXI.Container();
      cont.position.set(s.P.x, s.P.y);
      cont.eventMode = 'none';
      const art = new PIXI.Graphics(); art.eventMode = 'none';
      cont.addChild(art);
      D.drawPanel(art, s);
      world.addChild(cont);
      return { cont, art, stage: s };
    });

    /* ---------------- cam followers (rollers) ---------------- */
    const rollerViews = model.stages.map((s) => {
      const c = new PIXI.Container();
      const g = new PIXI.Graphics();
      D.circle(g, 0, 0, 13, 0xe8eef8, 1, 0x10182c, 3);
      D.circle(g, 0, 0, 6, s.color, 1);
      g.eventMode = 'none';
      c.addChild(g);
      c.eventMode = 'none';
      world.addChild(c);
      return { cont: c, g };
    });

    /* ---------------- stage badges ---------------- */
    const badgeG = addG(world);
    const badgeTexts = model.stages.map((s, i) => {
      const t = new PIXI.Text({
        text: String(i + 1),
        style: { fontFamily: '"Segoe UI","Microsoft YaHei",sans-serif', fontSize: 17, fontWeight: '700', fill: 0x0b1220 },
      });
      t.anchor.set(0.5);
      t.eventMode = 'none';
      t.position.set(s.P.x, s.P.y - 60);
      labelLayer.addChild(t);
      return t;
    });

    /* ---------------- lever handle (interactive) ---------------- */
    const leverGroup = new PIXI.Container();
    leverGroup.eventMode = 'static';
    leverGroup.cursor = 'grab';
    leverGroup.hitArea = new PIXI.Rectangle(-58, -100, 116, 140);
    const leverArt = new PIXI.Graphics(); leverArt.eventMode = 'none';
    leverGroup.addChild(leverArt);
    // carriage + vertical T grip (amber = the one user drags)
    D.rrect(leverArt, -30, -20, 60, 42, 10, 0x2b3a63, 1, 0x9fc8ff, 3);
    D.rrect(leverArt, -11, -78, 22, 64, 10, 0xd98a2b, 1, 0xffd9a0, 3);
    D.circle(leverArt, 0, -82, 15, 0xffb454, 1, 0x7a4a12, 3);
    D.circle(leverArt, 0, -82, 6, 0xfff0d8, 0.9);
    D.circle(leverArt, 0, 0, 8, 0x0b1220, 1, 0x9fc8ff, 2);
    const hintRing = new PIXI.Graphics(); hintRing.eventMode = 'none';
    leverGroup.addChild(hintRing);
    world.addChild(leverGroup);

    makeLabel(labelLayer, '变形拉杆 · 拖动我', 330, 812, '#ffcf8a', 20, { anchor: 'center' });

    /* ---------------- power-flow overlay + selection ring ---------------- */
    const powerG = addG(world);
    const selG = addG(world);

    /* ---------------- lever dragging (window listeners + viewport inverse) ---- */
    const toWorld = (clientX, clientY) => {
      // Pixi v8 EventSystem.mapPositionToPoint mutates the passed Point and
      // returns undefined — read the mutated point, then inverse the viewport.
      const pt = new PIXI.Point();
      events.mapPositionToPoint(pt, clientX, clientY);
      return viewport.toLocal(pt);
    };
    let leverDrag = false;
    leverGroup.on('pointerdown', (e) => {
      e.stopPropagation();                 // do not start viewport pan
      leverDrag = true;
      leverGroup.cursor = 'grabbing';
      if (canvas) canvas.style.cursor = 'grabbing';
      handlers.onLeverDragStart && handlers.onLeverDragStart();
      const move = (ev) => {
        if (!leverDrag) return;
        const p = toWorld(ev.clientX, ev.clientY);
        const L = model.LEVER;
        const x = (p.x - L.o.x) * L.s.x + (p.y - L.o.y) * L.s.y;
        const u = clamp((x - L.xMin) / (L.xMax - L.xMin), 0, 1);
        handlers.setU && handlers.setU(u, 'lever');
      };
      const up = () => {
        leverDrag = false;
        leverGroup.cursor = 'grab';
        if (canvas) canvas.style.cursor = '';
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        handlers.onLeverDragEnd && handlers.onLeverDragEnd();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });

    /* ---------------- state sync ---------------- */
    let selected = null;
    let flow = 0;

    function setSelected(i) { selected = i; }

    function drawLatchPin(g, P, ang, insert, color) {
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const tipR = lerp(50, 24, insert);
      const tx = P.x + dx * tipR, ty = P.y + dy * tipR;
      const hx = P.x + dx * 58, hy = P.y + dy * 58;
      // housing
      D.circle(g, hx, hy, 14, 0x222c44, 1, 0x8aa4d8, 2.5);
      D.circle(g, hx, hy, 6, 0x10182c, 1);
      // pin body (slides along the axis)
      const tailX = tx + dx * 34, tailY = ty + dy * 34;
      D.line(g, tx, ty, tailX, tailY, 9, 0x0e1526, 1);
      D.line(g, tx, ty, tailX, tailY, 5.5, 0xc6d0e2, 0.95);
      // pin tip / status cap
      D.circle(g, tx, ty, 8, color, 0.35 + 0.65 * insert, 0x0a0f1c, 2);
      if (insert > 0.8) {
        g.circle(tx, ty, 13).stroke({ width: 2, color, alpha: 0.55 });
      }
    }

    function drawPolyline(g, pts, width, color, alpha) {
      if (pts.length < 2) return;
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke({ width, color, alpha, cap: 'round', join: 'round' });
    }

    function polyLength(pts) {
      let L = 0;
      for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      return L;
    }
    function pointAt(pts, dist) {
      let d = dist;
      for (let i = 1; i < pts.length; i++) {
        const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        if (d <= seg) {
          const t = seg ? d / seg : 0;
          return { x: lerp(pts[i - 1].x, pts[i].x, t), y: lerp(pts[i - 1].y, pts[i - 1].y, t) };
        }
        d -= seg;
      }
      return pts[pts.length - 1];
    }

    function update(state, time, dt, motion) {
      // gears
      for (let i = 0; i < gearViews.length; i++) {
        gearViews[i].spin.rotation = state.gears[i].psi;
      }
      // lever
      leverGroup.position.set(state.lever.Q.x, state.lever.Q.y);
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
      hintRing.clear();
      hintRing.circle(0, -40, 52 + pulse * 7).stroke({ width: 2.5, color: 0xffb454, alpha: 0.25 + 0.35 * (1 - pulse) });
      hintRing.circle(0, -40, 66 + pulse * 10).stroke({ width: 1.5, color: 0xffb454, alpha: 0.12 + 0.18 * (1 - pulse) });

      // input rod
      D.drawRod(inputRodG, state.lever.Q, state.lever.A0, 11);

      // stages
      for (let i = 0; i < model.stages.length; i++) {
        const s = state.stages[i];
        const view = panelViews[i];
        view.cont.rotation = s.phi;
        D.drawRod(stageRodGs[i], s.C, s.B, 8);
        rollerViews[i].cont.position.set(s.C.x, s.C.y);

        // latches
        const lg = latchGs[i]; lg.clear();
        const dirs = D.LATCH_DIRS[s.key];
        drawLatchPin(lg, s.P, dirs.home, s.homeInsert, D.C.red);
        drawLatchPin(lg, s.P, dirs.end, s.endInsert, D.C.green);

        // badge
        badgeG.clear(); // redrawn fully below per frame is wasteful; instead redraw all after loop
      }
      // redraw all badges in one pass
      badgeG.clear();
      for (let i = 0; i < state.stages.length; i++) {
        const s = state.stages[i];
        const bp = { x: s.P.x, y: s.P.y - 60 };
        const col = s.status === 'done' ? D.C.green : s.status === 'moving' || s.status === 'locking' ? s.color : 0x3a4663;
        badgeG.circle(bp.x, bp.y, 15).fill({ color: col, alpha: s.status === 'locked' ? 0.85 : 1 })
          .stroke({ width: 2, color: s.color, alpha: 0.9 });
        badgeTexts[i].position.set(bp.x, bp.y + 1);
        badgeTexts[i].style.fill = s.status === 'locked' ? 0xdfe8ff : 0x0b1220;
      }

      /* ---- power flow overlay ---- */
      powerG.clear();
      const gs = state.gears;
      const backbone = [state.lever.Q, state.lever.A0, gs[0].center];
      for (let i = 1; i < gs.length; i++) {
        backbone.push(gs[i].contact, gs[i].center);
      }
      drawPolyline(powerG, backbone, 5, 0x16324f, 0.7);
      drawPolyline(powerG, backbone, 2.2, D.C.cyan, 0.18 + 0.62 * state.u);

      const branches = [];
      for (let i = 0; i < state.stages.length; i++) {
        const s = state.stages[i];
        const gi = s.gearIndex;
        const pts = [gs[gi].center, s.C, s.B, s.P];
        branches.push({ pts, color: s.color, alpha: 0.18 + 0.82 * s.winT, active: s.winT > 0.02 });
        drawPolyline(powerG, pts, 4.5, 0x10233c, 0.65);
        drawPolyline(powerG, pts, 2, s.color, 0.22 + 0.7 * s.winT);
      }

      // flowing pulses (distance accumulation; faster while the lever moves)
      flow += dt * (motion ? 300 : 55);
      const drawPulses = (pts, color, alpha, spacing) => {
        const L = polyLength(pts);
        if (L < 1) return;
        const off = (flow * (spacing || 1)) % L;
        for (let k = 0; k < 2; k++) {
          const p = pointAt(pts, (off + (k * L) / 2) % L);
          powerG.circle(p.x, p.y, 9).fill({ color, alpha: 0.16 * alpha });
          powerG.circle(p.x, p.y, 4).fill({ color: 0xffffff, alpha: 0.8 * alpha });
          powerG.circle(p.x, p.y, 2.6).fill({ color, alpha: alpha });
        }
      };
      drawPulses(backbone, D.C.cyan, 0.35 + 0.65 * state.u, 1);
      for (const b of branches) if (b.active) drawPulses(b.pts, b.color, b.alpha, 1.7);

      /* ---- selection ring ---- */
      selG.clear();
      if (selected !== null && gearViews[selected]) {
        const g = gearViews[selected].gear;
        const c = g.center;
        const R = g.rOuter + 24 + Math.sin(time * 4) * 2.5;
        selG.circle(c.x, c.y, R).fill({ color: D.C.cyan, alpha: 0.05 });
        selG.circle(c.x, c.y, R).stroke({ width: 3, color: D.C.cyan, alpha: 0.95 });
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * TAU + time * 0.6;
          const x1 = c.x + Math.cos(a) * (R - 6), y1 = c.y + Math.sin(a) * (R - 6);
          const x2 = c.x + Math.cos(a) * (R + 8), y2 = c.y + Math.sin(a) * (R + 8);
          D.line(selG, x1, y1, x2, y2, 4, D.C.cyan, 0.95);
        }
      }
    }

    function makeLabel(parent, text, x, y, color, size, opts) {
      const t = new PIXI.Text({
        text,
        style: {
          fontFamily: '"Segoe UI","Microsoft YaHei","PingFang SC",sans-serif',
          fontSize: size || 18, fontWeight: '600', fill: color || '#dcebff',
        },
      });
      t.eventMode = 'none';
      const box = new PIXI.Graphics(); box.eventMode = 'none';
      const w = t.width + 18, h = t.height + 10;
      box.roundRect(-w / 2, -h / 2, w, h, 8).fill({ color: 0x0a1226, alpha: 0.72 })
        .stroke({ color: 0x6fa8ff, width: 1, alpha: 0.35 });
      const cont = new PIXI.Container();
      cont.position.set(x, y);
      if (opts && opts.anchor === 'center') t.anchor.set(0.5);
      else t.anchor.set(0.5, 0.5);
      cont.addChild(box); cont.addChild(t);
      parent.addChild(cont);
      return cont;
    }

    // Annotations (gear labels + stage numbers) stay above the machinery.
    world.addChild(labelLayer);

    return { world, update, setSelected, getSelected: () => selected, gearViews };
  }

  root.MECHA_RENDER = { createMechaScene };
})(typeof window !== 'undefined' ? window : globalThis);
