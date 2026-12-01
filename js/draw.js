/*
 * MECHA_DRAW — Pixi v8 Graphics builders for the mecha scene.
 * All geometry here is authored in the local frame of the object being drawn;
 * motion/rotation is driven by MECHA_KIN state in render.js.
 */
(function (root) {
  'use strict';
  const P = () => root.PIXI;

  const C = {
    rodOutline: 0x0e1526,
    rod: 0xd6deec,
    rodHi: 0xffffff,
    steel: 0xaebdd4,
    steelDark: 0x46536e,
    brass: 0xd8b35a,
    brassDark: 0x8a6d2f,
    darkMetal: 0x232c42,
    darker: 0x121a2e,
    ink: 0x070b16,
    cyan: 0x57c7ff,
    amber: 0xffb454,
    red: 0xff5d6c,
    green: 0x46e08a,
    label: 0xdcebff,
  };

  function poly(g, pts, fill, alpha, stroke, sw) {
    g.poly(pts);
    if (fill !== undefined && fill !== null) g.fill({ color: fill, alpha: alpha === undefined ? 1 : alpha });
    if (stroke !== undefined && stroke !== null) g.stroke({ color: stroke, width: sw || 2, alpha: 1 });
    return g;
  }

  function rrect(g, x, y, w, h, r, fill, alpha, stroke, sw) {
    g.roundRect(x, y, w, h, r);
    if (fill !== undefined && fill !== null) g.fill({ color: fill, alpha: alpha === undefined ? 1 : alpha });
    if (stroke !== undefined && stroke !== null) g.stroke({ color: stroke, width: sw || 2, alpha: 1 });
    return g;
  }

  function circle(g, x, y, r, fill, alpha, stroke, sw) {
    g.circle(x, y, r);
    if (fill !== undefined && fill !== null) g.fill({ color: fill, alpha: alpha === undefined ? 1 : alpha });
    if (stroke !== undefined && stroke !== null) g.stroke({ color: stroke, width: sw || 2, alpha: 1 });
    return g;
  }

  function line(g, x1, y1, x2, y2, width, color, alpha) {
    g.moveTo(x1, y1).lineTo(x2, y2).stroke({ width, color, alpha: alpha === undefined ? 1 : alpha, cap: 'round' });
    return g;
  }

  /* Road/shoulder wheel, drawn centred at (x,y) in the caller's local frame. */
  function drawWheel(g, x, y, r, accent) {
    circle(g, x, y, r, 0x0d1220, 0.96, 0x000000, 4);
    // tread blocks
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const x1 = x + Math.cos(a) * (r - 3), y1 = y + Math.sin(a) * (r - 3);
      const x2 = x + Math.cos(a) * (r + 5), y2 = y + Math.sin(a) * (r + 5);
      line(g, x1, y1, x2, y2, 5, 0x2a3349, 1);
    }
    circle(g, x, y, r * 0.62, 0x93a1ba, 1, 0x2c3650, 3);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      line(g, x, y, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, 7, 0x39455f, 1);
    }
    circle(g, x, y, r * 0.2, accent || C.cyan, 1, 0x1a2236, 2);
    circle(g, x, y, r * 0.07, 0x0c1120, 1);
  }

  /*
   * Gear with true involute-ish trapezoid teeth sized by module.
   * Tooth centres sit at local angles k*p (tooth at angle 0), which is the
   * phase convention the kinematic mesh assembly uses.
   */
  function drawGear(g, gear, tint) {
    const z = gear.z, rp = gear.rPitch, m = (2 * rp) / z;
    const p = (Math.PI * 2) / z;
    const rootR = rp - m * 0.9;
    const tipR = gear.rOuter;
    const hwRoot = p * 0.30, hwTip = p * 0.19;
    const toothFill = tint === 'brass' ? C.brass : C.steel;
    const toothEdge = tint === 'brass' ? C.brassDark : 0x55627e;

    for (let k = 0; k < z; k++) {
      const a = k * p;
      const pts = [
        rootR * Math.cos(a - hwRoot), rootR * Math.sin(a - hwRoot),
        tipR * Math.cos(a - hwTip), tipR * Math.sin(a - hwTip),
        tipR * Math.cos(a + hwTip), tipR * Math.sin(a + hwTip),
        rootR * Math.cos(a + hwRoot), rootR * Math.sin(a + hwRoot),
      ];
      poly(g, pts, toothFill, 0.96, toothEdge, 1.6);
    }

    // body web
    circle(g, 0, 0, rp - m * 1.15, C.darkMetal, 0.95, 0x6f86b8, 2.5);
    // pitch circle (technical reference — proves the mesh radius)
    g.circle(0, 0, rp).stroke({ width: 1.4, color: 0xffffff, alpha: 0.30 });

    // spokes
    const spokes = z >= 20 ? 6 : 5;
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2 + p * 0.5;
      const x1 = Math.cos(a) * 26, y1 = Math.sin(a) * 26;
      const x2 = Math.cos(a) * (rp - 18), y2 = Math.sin(a) * (rp - 18);
      line(g, x1, y1, x2, y2, 15, tint === 'brass' ? 0x6e5526 : 0x39455f, 0.95);
      line(g, x1, y1, x2, y2, 4, 0xffffff, 0.16);
    }
    // hub + bolts
    circle(g, 0, 0, 27, tint === 'brass' ? C.brass : 0xc3cedf, 1, 0x1a2236, 3);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      circle(g, Math.cos(a) * 17, Math.sin(a) * 17, 3.4, C.darker, 1);
    }
    circle(g, 0, 0, 10, C.ink, 1, 0x6f86b8, 2);
  }

  /* Coaxial cam disc + Archimedean/dwell groove (points already in gear frame). */
  function drawCam(g, stage) {
    const pts = stage.groove;
    let maxR = 60;
    for (const q of pts) maxR = Math.max(maxR, Math.hypot(q.x, q.y));
    stage.camR = maxR + 26;
    // disc
    circle(g, 0, 0, stage.camR, 0x131c33, 0.92, stage.color, 2.5);
    g.circle(0, 0, stage.camR - 8).stroke({ width: 1.2, color: stage.color, alpha: 0.35 });
    // index ticks
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      line(g, Math.cos(a) * (stage.camR - 6), Math.sin(a) * (stage.camR - 6),
        Math.cos(a) * (stage.camR - (k % 6 === 0 ? 18 : 12)), Math.sin(a) * (stage.camR - (k % 6 === 0 ? 18 : 12)),
        2, stage.color, k % 6 === 0 ? 0.8 : 0.35);
    }
    // groove channel (dark) + centre line (stage accent)
    if (pts.length > 1) {
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke({ width: 15, color: 0x04070f, alpha: 0.95, cap: 'round', join: 'round' });
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke({ width: 3.6, color: stage.color, alpha: 0.95, cap: 'round', join: 'round' });
      // groove end markers
      circle(g, pts[0].x, pts[0].y, 6, stage.color, 1, C.ink, 2);
      circle(g, pts[pts.length - 1].x, pts[pts.length - 1].y, 6, stage.color, 1, C.ink, 2);
    }
  }

  /* Latch pin directions (fixed world angles) and notch local angles. */
  const LATCH_DIRS = {
    chest:    { home: 2.15, end: -1.10 },
    shoulder: { home: 2.65, end: 1.90 },
    arm:      { home: 1.95, end: -0.55 },
    leg:      { home: 2.55, end: 0.95 },
    tail:     { home: -0.55, end: 2.55 },
  };

  /*
   * Armour panel art in panel-local frame (hinge at origin, container rotation
   * = solved panel angle phi). Semi-transparent so the mechanism behind shows.
   */
  function drawPanel(g, stage) {
    const col = stage.color;
    const light = 0xbfe4ff;
    const b = stage.b;

    // hinge bracket (fixed-axis side of the rotating panel)
    circle(g, 0, 0, 38, C.darkMetal, 0.96, 0x8aa4d8, 3);
    circle(g, 0, 0, 22, 0x10182c, 1, 0x3a4663, 2);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      circle(g, Math.cos(a) * 30, Math.sin(a) * 30, 3, 0x9fb2d4, 0.9);
    }

    // latch notch slots on the bracket (local angles derived from fixed pin dirs)
    const ld = LATCH_DIRS[stage.key];
    const hn = ld.home - stage.h; // home notch local angle (stage.h === 0)
    const en = ld.end - stage.d;   // end notch local angle
    for (const na of [hn, en]) {
      const nx = Math.cos(na) * 31, ny = Math.sin(na) * 31;
      circle(g, nx, ny, 8.5, C.ink, 1, 0x000000, 2);
      circle(g, nx, ny, 4, 0x0a0f1c, 1);
    }

    switch (stage.art) {
      case 'chest': drawChest(g, stage, col, light); break;
      case 'shoulder': drawShoulder(g, stage, col, light); break;
      case 'arm': drawArm(g, stage, col, light); break;
      case 'leg': drawLeg(g, stage, col, light); break;
      case 'tail': drawTail(g, stage, col, light); break;
    }

    // drive lug at local (b,0) — the connecting rod endpoint B is exactly here
    circle(g, b, 0, 15, 0xcfd8e8, 1, 0x39455f, 3);
    circle(g, b, 0, 5.5, C.ink, 1, stage.color, 2);
  }

  function panelFinish(g, col, light) {
    // shared subtle edge highlight pass is done per-shape; this adds rivets
  }

  function drawChest(g, s, col, light) {
    const L = s.plateLen, W = s.plateW;
    rrect(g, -W / 2, -L, W, L, 30, col, 0.46, light, 3.5);
    poly(g, [-W / 2 + 14, -L + 26, W / 2 - 14, -L + 26, W / 2 - 40, -150, -W / 2 + 40, -150],
      0xffffff, 0.10);
    line(g, 0, -L + 18, 0, -14, 6, 0x0a1224, 0.55);
    for (const yy of [-L * 0.72, -L * 0.45, -L * 0.22]) {
      line(g, -W / 2 + 18, yy, W / 2 - 18, yy, 3.5, 0x0a1224, 0.5);
    }
    rrect(g, -W / 2, -L, W, 26, 12, col, 0.95);
    rrect(g, -86, -210, 58, 16, 8, 0x0a1224, 0.75);
    rrect(g, 28, -210, 58, 16, 8, 0x0a1224, 0.75);
    // stowed front road wheel (rotates with the plate to the vehicle position)
    drawWheel(g, -145, -218, 72, col);
    // head rides on the chest plate: at home it is the robot head, at deploy
    // it folds to the vehicle nose (position is the same rigid panel transform)
    drawHead(g, -5, -472, 0.92);
  }

  function drawShoulder(g, s, col, light) {
    // At home the long blade is stored along the upper arm (local angle
    // +1.15, down-right); the panel's solved rotation d=+1.05 swings the
    // blade axis to world angle ~2.20 (down-left) over the front wheel.
    const ax = 0.408, ay = 0.913;
    const px = -ay, py = ax;                 // perpendicular
    const r0 = 24, r1 = s.plateLen, w0 = 88, w1 = 52;
    // pauldron cap over the shoulder joint
    circle(g, ax * 92, ay * 92, 92, col, 0.42, light, 3.5);
    circle(g, ax * 92, ay * 92, 56, 0x0a1224, 0.28);
    // long fender blade (flat tapered plate)
    const pts = [
      ax * r0 + px * w0, ay * r0 + py * w0,
      ax * r1 + px * w1, ay * r1 + py * w1,
      ax * r1 - px * w1, ay * r1 - py * w1,
      ax * r0 - px * w0, ay * r0 - py * w0,
    ];
    poly(g, pts, col, 0.5, light, 3.5);
    circle(g, ax * r1, ay * r1, w1, col, 0.5, light, 3.5);
    // plate seams + accent spine
    for (let k = 1; k <= 3; k++) {
      const rr = 118 + k * 52;
      line(g, ax * rr + px * 36, ay * rr + py * 36, ax * rr - px * 36, ay * rr - py * 36, 3, 0x0a1224, 0.5);
    }
    line(g, ax * 150, ay * 150, ax * (r1 - 26), ay * (r1 - 26), 9, 0xffffff, 0.32);
    line(g, ax * 150, ay * 150, ax * (r1 - 26), ay * (r1 - 26), 3.5, col, 0.95);
  }

  function drawArm(g, s, col, light) {
    const L = s.plateLen, W = s.plateW;
    rrect(g, -W / 2, 12, W, L - 12, 24, col, 0.5, light, 3.5);
    rrect(g, -W / 2, 12, W, 24, 11, col, 0.95);
    circle(g, 0, 150, 42, 0x0a1224, 0.30, light, 2);
    rrect(g, -62, L - 78, 124, 66, 18, C.darkMetal, 0.92, 0x6f86b8, 2.5); // fist / end block
    for (const yy of [110, 200]) line(g, -W / 2 + 14, yy, W / 2 - 14, yy, 3, 0x0a1224, 0.5);
    line(g, -W / 2 + 12, 40, -W / 2 + 12, L - 90, 5, 0xffffff, 0.22);
  }

  function drawLeg(g, s, col, light) {
    const L = s.plateLen, W = s.plateW;
    rrect(g, -W / 2, 8, W, L - 8, 26, col, 0.5, light, 3.5);
    rrect(g, -W / 2, 8, W, 24, 11, col, 0.95);
    circle(g, 0, 150, 48, 0x0a1224, 0.30, light, 2.5); // knee
    poly(g, [-W / 2 + 16, 190, W / 2 - 16, 190, W / 2 - 30, L - 10, -W / 2 + 30, L - 10],
      0xffffff, 0.08);
    for (const yy of [210, 245]) line(g, -W / 2 + 16, yy, W / 2 - 16, yy, 3, 0x0a1224, 0.5);
    // stowed rear road wheel at the plate's lower end
    drawWheel(g, -28, 250, 58, col);
  }

  function drawTail(g, s, col, light) {
    const L = s.plateLen, W = s.plateW;
    rrect(g, -W / 2, -L, W, L, 34, col, 0.46, light, 3.5);
    // twin fin ridges
    poly(g, [-W / 2 + 10, -L + 30, -W / 2 + 44, -L + 30, -W / 2 + 30, -120, -W / 2 + 6, -120], col, 0.7, light, 2);
    poly(g, [W / 2 - 10, -L + 30, W / 2 - 44, -L + 30, W / 2 - 30, -120, W / 2 - 6, -120], col, 0.7, light, 2);
    rrect(g, -W / 2, -L, W, 28, 13, col, 0.95);
    line(g, 0, -L + 20, 0, -16, 6, 0x0a1224, 0.5);
    for (const yy of [-L * 0.7, -L * 0.42]) line(g, -W / 2 + 20, yy, W / 2 - 20, yy, 3.5, 0x0a1224, 0.5);
    // rear light strip
    rrect(g, -70, -L + 44, 140, 12, 6, C.red, 0.9);
  }

  /* Redraw a connecting rod each frame (fixed length is enforced by kinematics). */
  function drawRod(g, a, b, thick) {
    g.clear();
    const w = thick || 9;
    line(g, a.x, a.y, b.x, b.y, w + 5, C.rodOutline, 0.95);
    line(g, a.x, a.y, b.x, b.y, w, C.rod, 0.97);
    line(g, a.x, a.y, b.x, b.y, Math.max(2, w * 0.28), C.rodHi, 0.5);
    circle(g, a.x, a.y, w * 0.78, C.steel, 1, C.rodOutline, 2.5);
    circle(g, b.x, b.y, w * 0.78, C.steel, 1, C.rodOutline, 2.5);
    circle(g, a.x, a.y, 3, C.ink, 1);
    circle(g, b.x, b.y, 3, C.ink, 1);
  }

  /* Static background: world grid, ground line + hatching. */
  function drawBackground(g, WORLD) {
    const step = 100;
    for (let x = 0; x <= WORLD.w; x += step) {
      const major = x % 500 === 0;
      g.moveTo(x, 0).lineTo(x, WORLD.h).stroke({ width: major ? 1.6 : 1, color: 0x2a4a86, alpha: major ? 0.28 : 0.12 });
    }
    for (let y = 0; y <= WORLD.h; y += step) {
      const major = y % 500 === 0;
      g.moveTo(0, y).lineTo(WORLD.w, y).stroke({ width: major ? 1.6 : 1, color: 0x2a4a86, alpha: major ? 0.28 : 0.12 });
    }
    // ground
    const gy = WORLD.groundY;
    line(g, 260, gy, 1960, gy, 4, 0x5d7bb8, 0.55);
    for (let x = 280; x < 1960; x += 46) {
      line(g, x, gy + 4, x - 22, gy + 30, 2.5, 0x3a5288, 0.5);
    }
    // frame corner marks
    for (const [cx, cy, sx, sy] of [[60, 60, 1, 1], [WORLD.w - 60, 60, -1, 1], [60, WORLD.h - 60, 1, -1], [WORLD.w - 60, WORLD.h - 60, -1, -1]]) {
      line(g, cx, cy, cx + 46 * sx, cy, 3, 0x57c7ff, 0.5);
      line(g, cx, cy, cx, cy + 46 * sy, 3, 0x57c7ff, 0.5);
    }
  }

  /* Mecha head — drawn in the caller's frame; the chest panel carries it so
     it folds forward into the vehicle nose as stage 1 deploys. */
  function drawHead(g, cx, cy, k) {
    k = k || 1;
    const P = (arr) => arr.map((v, i) => (i % 2 === 0 ? cx + v * k : cy + v * k));
    poly(g, P([-78, 30, -52, -46, 10, -64, 66, -30, 74, 26, 30, 52, -40, 52]),
      0x33405f, 1, 0x8aa4d8, 3 * k);
    poly(g, P([-66, -18, 40, -26, 52, 6, -60, 12]), 0x10182c, 1);
    // visor (faces left)
    line(g, cx - 58 * k, cy - 4 * k, cx + 18 * k, cy - 10 * k, 9 * k, C.cyan, 0.95);
    line(g, cx - 58 * k, cy - 4 * k, cx + 18 * k, cy - 10 * k, 3 * k, 0xffffff, 0.8);
    // antenna + crest
    line(g, cx + 30 * k, cy - 58 * k, cx + 52 * k, cy - 104 * k, 5 * k, 0x8aa4d8, 1);
    circle(g, cx + 52 * k, cy - 106 * k, 6 * k, C.amber, 1);
    poly(g, P([-10, -62, 18, -96, 34, -58]), 0x46536e, 1, 0x8aa4d8, 2 * k);
  }

  /* Fixed inner skeleton of the mecha (dark frame beams — also the vehicle
     chassis frame once the armour deploys). */
  function drawSkeleton(g) {
    const beam = (x1, y1, x2, y2, w) => {
      line(g, x1, y1, x2, y2, w + 8, 0x0a0f1d, 0.9);
      line(g, x1, y1, x2, y2, w, 0x2b3654, 1);
      line(g, x1, y1, x2, y2, Math.max(2, w * 0.18), 0x55688f, 0.5);
    };
    // spine + shoulder beam + pelvis (the transmission mounting frame)
    beam(1150, 400, 1150, 940, 26);
    beam(1000, 470, 1270, 470, 22);
    rrect(g, 1030, 918, 230, 86, 20, 0x222c44, 0.98, 0x46536e, 3);
    rrect(g, 1060, 936, 170, 20, 8, 0x39455f, 0.8);
    // front leg / landing strut
    beam(1120, 980, 1095, 1000, 26);
    beam(1095, 1000, 1060, 1050, 24);
    rrect(g, 968, 1038, 182, 36, 14, 0x222c44, 0.98, 0x46536e, 3);
    // rear leg strut (under the leg armour hinge)
    beam(1230, 900, 1230, 1060, 26);
    rrect(g, 1150, 1052, 170, 34, 14, 0x222c44, 0.98, 0x46536e, 3);
    // backpack / rear power pack (fixed, partly covered by the tail plate)
    rrect(g, 1238, 420, 158, 226, 22, 0x1d2740, 0.98, 0x46536e, 3);
    rrect(g, 1256, 444, 122, 18, 8, 0x39455f, 0.9);
    for (let k = 0; k < 4; k++) rrect(g, 1256, 486 + k * 34, 122, 12, 6, 0x0e1526, 0.9);
  }

  /* Lever guide rail (fixed) along the slider axis. */
  function drawLeverRail(g, LEVER) {
    const { o, s, xMin, xMax } = LEVER;
    const p = (x) => ({ x: o.x + x * s.x, y: o.y + x * s.y });
    const a = p(xMin - 40), b = p(xMax + 40);
    line(g, a.x, a.y, b.x, b.y, 36, 0x10182c, 1);
    line(g, a.x, a.y, b.x, b.y, 26, 0x2b3654, 1);
    line(g, a.x, a.y, b.x, b.y, 11, 0x070b16, 1);
    // ticks
    for (let x = xMin; x <= xMax; x += 24) {
      const q = p(x);
      line(g, q.x, q.y - 16, q.x, q.y + 16, 2, 0x6f86b8, 0.55);
    }
    // end stops
    for (const q of [p(xMin - 40), p(xMax + 40)]) {
      rrect(g, q.x - 12, q.y - 26, 24, 52, 8, 0x39455f, 1, 0x8aa4d8, 2);
    }
    // crank centre mount
    circle(g, o.x, o.y, 10, C.brass, 1, C.ink, 2);
  }

  root.MECHA_DRAW = { C, poly, rrect, circle, line, drawWheel, drawGear, drawCam, drawPanel, drawRod, drawBackground, drawSkeleton, drawLeverRail, LATCH_DIRS };
})(typeof window !== 'undefined' ? window : globalThis);
