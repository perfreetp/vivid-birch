/*
 * MECHA KINEMATICS — pure geometry for the transformable mecha.
 *
 * Single scalar state u in [0,1]: 0 = humanoid, 1 = vehicle.
 * Every moving part is a pure function of u:
 *   lever slider x  -> slider-crank closure -> input crank angle phi
 *   phi             -> gear train rotations (external mesh: opposite sign,
 *                      angular ratio = inverse tooth ratio) + mesh phase walk
 *   gear angle      -> Archimedean cam groove lift y (real cam profile)
 *   y + fixed rod   -> circle-intersection four-bar/slider linkage -> panel angle
 *   panel angle      -> spring latch pin profiles (home lock / end lock)
 *
 * No keyframed animation: all angles below are solved from loop-closure geometry.
 *
 * Works as a classic browser global (window.MECHA_KIN) and as a Node module
 * (tools/check.cjs uses it to validate the mechanism numerically).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MECHA_KIN = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mod = (v, m) => ((v % m) + m) % m;
  const angDiff = (a, b) => { // signed shortest difference a-b in (-PI, PI]
    let d = mod(a - b + Math.PI, TAU) - Math.PI;
    return d;
  };

  function pdist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function pv(x, y) { return { x, y }; }

  /* Intersections of circles (c1,r1) and (c2,r2). Returns [pA,pB] or null. */
  function circleIntersections(c1, r1, c2, r2) {
    const dx = c2.x - c1.x, dy = c2.y - c1.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-9) return null;
    if (d > r1 + r2 + 1e-6 || d < Math.abs(r1 - r2) - 1e-6) return null;
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const h2 = r1 * r1 - a * a;
    const h = Math.sqrt(Math.max(0, h2));
    const ux = dx / d, uy = dy / d;
    const mx = c1.x + a * ux, my = c1.y + a * uy;
    const px = -uy, py = ux;
    return [pv(mx + h * px, my + h * py), pv(mx - h * px, my - h * py)];
  }

  /* ------------------------------------------------------------------ */
  /* Layout / machine definition                                         */
  /* ------------------------------------------------------------------ */

  const WORLD = { w: 2200, h: 1300, groundY: 1120 };

  // Gear train: g0 is the input crank gear (driven by the lever rod).
  // Segment angles are world directions (radians, Pixi convention: +y down)
  // of the centre line from gear i-1 to gear i. Centre distances are exactly
  // rPitch[i-1] + rPitch[i] so pitch circles touch at the mesh point.
  const MODULE = 10; // pitch radius = z * MODULE / 2
  const GEAR_DEFS = [
    { id: 'g0', name: '输入曲柄齿轮', z: 24, segDeg: null,  desc: '拉杆连杆驱动的曲柄齿轮' },
    { id: 'g1', name: '胸甲传动齿轮', z: 16, segDeg: -40,   desc: '啮合 g0，驱动胸甲鼻罩' },
    { id: 'g2', name: '肩甲传动齿轮', z: 20, segDeg: -6,    desc: '啮合 g1，驱动肩甲翼板' },
    { id: 'g3', name: '臂甲传动齿轮', z: 14, segDeg: -50,   desc: '啮合 g2，驱动臂甲侧门' },
    { id: 'g4', name: '腿甲传动齿轮', z: 22, segDeg: 16,    desc: '啮合 g3，驱动腿甲下梁' },
    { id: 'g5', name: '末端装甲齿轮', z: 18, segDeg: -26,   desc: '啮合 g4，动力链最末端' },
  ];
  const O0 = pv(700, 880);

  // Lever / slider-crank. The handle IS the slider crosshead Q moving on the
  // straight guide whose increasing-x axis is s (here pointing left).
  const LEVER = {
    o: O0,
    axisDeg: 180,          // slider axis world direction
    crankR: 62,            // crank pin radius on g0 web
    rodL: 235,             // connecting rod Q <-> crank pin A0
    gripHalf: 46,          // handle hit half-size (render only)
  };
  LEVER.s = pv(Math.cos(LEVER.axisDeg * D2R), Math.sin(LEVER.axisDeg * D2R));
  LEVER.n = pv(-LEVER.s.y, LEVER.s.x);
  LEVER.xMin = LEVER.rodL - LEVER.crankR; // 173  (crank folded, phi = PI)
  LEVER.xMax = LEVER.rodL + LEVER.crankR; // 297  (crank extended, phi = 0)

  // Five armour stages, each driven by gear index `gear` (g1..g5).
  // h/d are the panel-container rotation at humanoid home / vehicle deployed.
  // The drive pin sits at panel-local (b, 0); the mechanism synthesiser places
  // the cam follower C0 + guide a and the fixed rod length so that the linkage
  // closes exactly at both endpoint poses.
  const STAGE_DEFS = [
    {
      key: 'chest', gear: 1, name: '胸甲前板', role: '车头鼻罩',
      P: pv(990, 800), h: 0, d: -1.85, b: 78,
      u0: 0.06, u1: 0.22,
      color: 0x4ea8de, colorCss: '#4ea8de',
      plateLen: 400, plateW: 250, art: 'chest',
    },
    {
      key: 'shoulder', gear: 2, name: '肩甲翼板', role: '前轮翼子板',
      P: pv(1120, 520), h: 0, d: 1.05, b: 70,
      u0: 0.22, u1: 0.38,
      color: 0x6fb7ff, colorCss: '#6fb7ff',
      plateLen: 330, plateW: 210, art: 'shoulder',
    },
    {
      key: 'arm', gear: 3, name: '前臂装甲', role: '车身侧门',
      P: pv(1260, 660), h: 0, d: -1.05, b: 66,
      u0: 0.38, u1: 0.54,
      color: 0x58d6c8, colorCss: '#58d6c8',
      plateLen: 340, plateW: 150, art: 'arm',
    },
    {
      key: 'leg', gear: 4, name: '大腿腿甲', role: '底盘侧梁',
      P: pv(1230, 880), h: 0, d: -1.33, b: 72,
      u0: 0.54, u1: 0.70,
      color: 0x8a7ff0, colorCss: '#8a7ff0',
      plateLen: 270, plateW: 190, art: 'leg',
    },
    {
      key: 'tail', gear: 5, name: '末端背甲片', role: '车尾甲板',
      P: pv(1280, 640), h: 0, d: 2.02, b: 74,
      u0: 0.70, u1: 0.90,
      color: 0xffb454, colorCss: '#ffb454',
      plateLen: 372, plateW: 206, art: 'tail',
    },
  ];

  // Latch pin profile: spring pin riding a notch cam on the panel bracket.
  // insert=1 -> pin fully in notch (locked); 0 -> fully retracted on ramp.
  const LATCH = { rampRad: 0.22, deadRad: 0.045, travel: 26 };

  function latchInsert(phi, notchAngle) {
    const ad = Math.abs(angDiff(phi, notchAngle));
    if (ad <= LATCH.deadRad) return 1;
    return clamp(1 - (ad - LATCH.deadRad) / LATCH.rampRad, 0, 1);
  }

  /* ------------------------------------------------------------------ */
  /* Model construction: gear centres + mesh assembly phases              */
  /* ------------------------------------------------------------------ */

  function buildGearTrain() {
    const gears = GEAR_DEFS.map((def, i) => {
      const z = def.z;
      const r = (z * MODULE) / 2;          // pitch radius
      const outer = r + MODULE * 1.15;     // addendum-ish outer radius
      return { ...def, index: i, rPitch: r, rOuter: outer, p: TAU / z, center: pv(0, 0), phase: 0 };
    });
    gears[0].center = { ...O0 };

    for (let i = 1; i < gears.length; i++) {
      const prev = gears[i - 1], g = gears[i];
      const beta = g.segDeg * D2R;
      const D = prev.rPitch + g.rPitch;     // exact mesh centre distance
      g.center = pv(prev.center.x + D * Math.cos(beta), prev.center.y + D * Math.sin(beta));
      g.segRad = beta;
      g.meshFrom = i - 1;
      g.meshBeta = beta;                    // world angle prev -> g
      // Mesh contact point (pitch-circle tangency).
      g.contact = pv(prev.center.x + prev.rPitch * Math.cos(beta),
                     prev.center.y + prev.rPitch * Math.sin(beta));
    }

    // g0's rendered rotation at u=0 is fixed by the slider-crank assembly:
    // crank pin is mounted at gear-local angle 0 and must sit at A(phi=PI).
    const gammaS = Math.atan2(LEVER.s.y, LEVER.s.x);
    gears[0].phase = gammaS + Math.PI;

    // Walk the chain: given rot_i at the contact, choose rot_j so that a tooth
    // centre of one gear meets a gap centre of the other (tau_i + tau_j = 0.5).
    for (let i = 0; i < gears.length - 1; i++) {
      const a = gears[i], b = gears[i + 1];
      const betaAB = b.segRad;                     // world direction a -> b
      const qA = mod((betaAB - a.phase) / a.p, 1);          // tooth index at contact on a
      const qBneed = mod(0.5 - qA, 1);                      // required phase coord on b
      // contact direction on b is betaAB + PI
      b.phase = mod(betaAB + Math.PI - qBneed * b.p, TAU);
      b.meshPhaseQ = qBneed;
    }
    return gears;
  }

  /* ------------------------------------------------------------------ */
  /* Stage mechanism synthesis                                           */
  /* ------------------------------------------------------------------ */

  // For a stage intent (hinge P, home h, deploy d, drive-arm radius b) find a
  // cam-follower guide (home roller C0 = O_g + rho*(cos theta,sin theta),
  // guide unit a=(cos gamma,sin gamma)) and rod length ell such that the
  // connecting rod closes at B_h (y=0) and B_d (y=Ymax). The runtime then
  // solves the same circle closure for every intermediate y.
  function synthesizeStage(stage, gear) {
    const P = stage.P, b = stage.b;
    const Bh = pv(P.x + b * Math.cos(stage.h), P.y + b * Math.sin(stage.h));
    const Bd = pv(P.x + b * Math.cos(stage.d), P.y + b * Math.sin(stage.d));
    const O = gear.center;

    let best = null;
    const N_TH = 30, N_GA = 40, N_RHO = 6;
    for (let ri = 0; ri < N_RHO; ri++) {
      const rho = lerp(60, 205, ri / (N_RHO - 1));
      for (let ti = 0; ti < N_TH; ti++) {
        const theta = (ti / N_TH) * TAU;
        const C0 = pv(O.x + rho * Math.cos(theta), O.y + rho * Math.sin(theta));
        const ell = pdist(C0, Bh);
        if (ell < 100 || ell > 470) continue;
        for (let gi = 0; gi < N_GA; gi++) {
          const gamma = (gi / N_GA) * TAU;
          const a = pv(Math.cos(gamma), Math.sin(gamma));
          const w = pv(C0.x - Bd.x, C0.y - Bd.y);
          const wa = w.x * a.x + w.y * a.y;
          const cc = w.x * w.x + w.y * w.y - ell * ell;
          const disc = wa * wa - cc;
          if (disc < 0) continue;
          const sq = Math.sqrt(disc);
          const roots = [-wa + sq, -wa - sq].filter((r) => r > 8);
          if (!roots.length) continue;
          const Y = Math.min(...roots);
          if (Y < 20 || Y > 210) continue;
          const Cd = pv(C0.x + Y * a.x, C0.y + Y * a.y);
          const r1 = pdist(Cd, O);
          if (r1 < 40 || r1 > 225) continue;
          // Sample the whole stroke on the selected assembly branch.
          let minRO = Infinity;
          let valid = true;
          let reversal = 0;
          let prevPhi = null;
          const NS = 26;
          const side0 = cross(C0.x - P.x, C0.y - P.y, Bh.x - P.x, Bh.y - P.y);
          for (let k = 0; k <= NS; k++) {
            const y = (Y * k) / NS;
            const C = pv(C0.x + y * a.x, C0.y + y * a.y);
            minRO = Math.min(minRO, pdist(C, O));
            const sols = circleIntersections(C, ell, P, b);
            if (!sols) { valid = false; break; }
            const B = pickBranch(sols, C, P, b, side0);
            if (!B) { valid = false; break; }
            const phi = Math.atan2(B.y - P.y, B.x - P.x);
            if (prevPhi !== null) {
              const step = angDiff(phi, prevPhi);
              if (step * (stage.d - stage.h) < 0 && Math.abs(step) > 0.02) reversal += Math.abs(step);
            }
            prevPhi = phi;
          }
          if (!valid || minRO < 34) continue;
          // Endpoint must land on Bd (branch-selected).
          const endSols = circleIntersections(Cd, ell, P, b);
          const Bend = pickBranch(endSols, Cd, P, b, side0);
          if (!Bend || pdist(Bend, Bd) > 1.5) continue;
          const endPhi = Math.atan2(Bend.y - P.y, Bend.x - P.x);
          const endErr = Math.abs(angDiff(endPhi, stage.d));
          if (endErr > 0.02) continue;
          // Cost: prefer moderate rod/stroke, compact cam orbit, smooth sweep.
          const camSpread = Math.abs(rho - r1);
          const cost = endErr * 100
            + reversal * 6
            + Math.abs(ell - 250) * 0.05
            + Math.abs(Y - 95) * 0.08
            + camSpread * 0.12
            + Math.max(0, 120 - rho) * 0.05
            + Math.max(0, r1 - 150) * 0.2;
          if (!best || cost < best.cost) {
            best = { C0, a, ell, Y, gamma, theta, rho, r1, cost, side0 };
          }
        }
      }
    }
    if (!best) {
      // Fallback: geometry that always closes (search should never reach here
      // with the tuned intents; kept so the page still renders).
      const C0 = pv(O.x + 110, O.y + 110);
      const a = pv(0, 1);
      const ell = pdist(C0, Bh);
      const Y = 90;
      return { C0, a, ell, Y, gamma: Math.PI / 2, theta: Math.PI / 4, rho: 155, r1: 200, cost: 1e9, side0: 1, fallback: true };
    }
    return best;
  }

  function cross(ax, ay, bx, by) { return ax * by - ay * bx; }

  // Pick the circle-intersection on the same assembly branch as the home pose,
  // using the sign of cross(C-P, B-P).
  function pickBranch(sols, C, P, b, side0) {
    if (!sols) return null;
    let chosen = null, bestScore = Infinity;
    for (const B of sols) {
      const s = cross(C.x - P.x, C.y - P.y, B.x - P.x, B.y - P.y);
      const score = Math.abs(Math.sign(s) - Math.sign(side0)); // 0 same side
      // also prefer the point at radius b (guaranteed by construction)
      const rb = Math.abs(pdist(B, P) - b);
      const total = score * 10 + rb;
      if (total < bestScore) { bestScore = total; chosen = B; }
    }
    return chosen;
  }

  /* ------------------------------------------------------------------ */
  /* Build the complete machine                                          */
  /* ------------------------------------------------------------------ */

  function buildModel() {
    const gears = buildGearTrain();
    const stages = STAGE_DEFS.map((def) => {
      const gear = gears[def.gear];
      const syn = synthesizeStage(def, gear);
      const stage = { ...def, gearIndex: def.gear, gearRef: gear, ...syn };
      // Cam window in absolute (unwrapped) gear-rotation coordinates.
      stage.psiStart = gearPsiAt(gears, def.gear, def.u0);
      stage.psiEnd = gearPsiAt(gears, def.gear, def.u1);
      // Cam groove local curve (sampled in the gear's own frame) for drawing.
      stage.groove = buildGrooveForStage(stage, gears);
      return stage;
    });
    return { WORLD, LEVER, GEAR_DEFS, gears, stages, LATCH, evaluate: (u) => evaluate(u, { gears, stages }) };
  }

  /* ------------------------------------------------------------------ */
  /* Per-frame evaluation                                                */
  /* ------------------------------------------------------------------ */

  function evaluate(u, model) {
    u = clamp(u, 0, 1);
    const { gears, stages } = model;

    // --- Lever slider-crank ---
    const x = LEVER.xMin + u * (LEVER.xMax - LEVER.xMin);
    const c = clamp((x * x + LEVER.crankR * LEVER.crankR - LEVER.rodL * LEVER.rodL) / (2 * x * LEVER.crankR), -1, 1);
    const phi0 = Math.acos(c);                 // crank angle in slider frame
    const d0 = phi0 - Math.PI;                // g0 rotation delta (negative)
    const gammaS = Math.atan2(LEVER.s.y, LEVER.s.x);

    const Q = pv(LEVER.o.x + x * LEVER.s.x, LEVER.o.y + x * LEVER.s.y);
    const A0 = pv(
      LEVER.o.x + LEVER.crankR * (Math.cos(phi0) * LEVER.s.x + Math.sin(phi0) * LEVER.n.x),
      LEVER.o.y + LEVER.crankR * (Math.cos(phi0) * LEVER.s.y + Math.sin(phi0) * LEVER.n.y)
    );

    // --- Gear train ---
    const gearState = gears.map((g, i) => {
      const delta = (i % 2 === 0 ? 1 : -1) * (gears[0].z / g.z) * d0;
      const psi = g.phase + delta;
      return {
        index: i, id: g.id, name: g.name, z: g.z,
        center: g.center, rPitch: g.rPitch, rOuter: g.rOuter, p: g.p,
        psi, rot: psi,                       // Pixi container rotation
        deltaDeg: delta * R2D,             // accumulated turn since u=0
        psiDeg: mod(psi, TAU) * R2D,       // assembly phase 0..360
        ratioToInput: gears[0].z / g.z,     // |omega_i / omega_0|
        direction: i === 0 ? 0 : (i % 2 === 0 ? 1 : -1), // + same as input delta sign convention
        contact: g.contact || null,
      };
    });

    // --- Stages: cam lift -> follower -> rod -> panel ---
    const stageState = stages.map((st) => {
      const g = gearState[st.gearIndex];
      const psi = g.psi;
      const tWin = clamp((psi - st.psiStart) / (st.psiEnd - st.psiStart), 0, 1);
      const y = st.Y * tWin;
      const C = pv(st.C0.x + y * st.a.x, st.C0.y + y * st.a.y);

      const sols = circleIntersections(C, st.ell, st.P, st.b);
      let B = sols ? pickBranch(sols, C, st.P, st.b, st.side0) : null;
      const phi = B ? Math.atan2(B.y - st.P.y, B.x - st.P.x) : st.h;
      // Unwrapped panel angle along the designed branch (for readouts/progress).
      const phiUnwrapped = st.h + angDiff(phi, st.h);
      const prog = clamp(Math.abs(angDiff(phi, st.h)) / Math.abs(angDiff(st.d, st.h)), 0, 1);

      const homeInsert = latchInsert(phiUnwrapped, st.h);
      const endInsert = latchInsert(phiUnwrapped, st.d);
      let status;
      if (tWin <= 0.001 && homeInsert > 0.8) status = 'locked';       // 起始卡榫锁定
      else if (endInsert > 0.8 && prog > 0.98) status = 'done';       // 到位卡榫锁定
      else if (tWin >= 0.999) status = 'locking';                     // 到位瞬间
      else status = 'moving';

      return {
        key: st.key, name: st.name, role: st.role, color: st.color, colorCss: st.colorCss,
        gearIndex: st.gearIndex, P: st.P, h: st.h, d: st.d, b: st.b,
        phi, phiUnwrapped, phiDeg: mod(phi, TAU) * R2D,
        prog, winT: tWin, y, Y: st.Y,
        C, C0: st.C0, a: st.a, ell: st.ell,
        B, rodEnd: B,
        homeInsert, endInsert,
        homeLocked: homeInsert > 0.8, endLocked: endInsert > 0.8,
        status, u0: st.u0, u1: st.u1,
        plateLen: st.plateLen, plateW: st.plateW, art: st.art,
        groove: st.groove,
      };
    });

    return {
      u, x, phi0, phi0Deg: phi0 * R2D, d0Deg: d0 * R2D,
      lever: { Q, A0, rodL: LEVER.rodL, xMin: LEVER.xMin, xMax: LEVER.xMax },
      gears: gearState,
      stages: stageState,
    };
  }

  // Gear absolute rotation psi at lever state u. phase is the u=0 assembly
  // rotation; delta follows the mesh ratio chain (telescopes to z0/zi).
  function gearPsiAt(gears, i, u) {
    const g0 = gears[0];
    const x = LEVER.xMin + clamp(u, 0, 1) * (LEVER.xMax - LEVER.xMin);
    const c = clamp((x * x + LEVER.crankR * LEVER.crankR - LEVER.rodL * LEVER.rodL) / (2 * x * LEVER.crankR), -1, 1);
    const phi = Math.acos(c); // chosen assembly branch: PI -> 0
    const d0 = phi - Math.PI;
    const gi = gears[i];
    const delta = (i % 2 === 0 ? 1 : -1) * (g0.z / gi.z) * d0;
    return gi.phase + delta;
  }

  // Build the cam groove correctly (needs the live gear psi function).
  function buildGrooveForStage(stage, gears) {
    const gear = gears[stage.gearIndex];
    const pts = [];
    const N = 180;
    for (let k = 0; k <= N; k++) {
      const u = lerp(0, 1, k / N);
      const psi = gearPsiAt(gears, stage.gearIndex, u);
      const x = LEVER.xMin + u * (LEVER.xMax - LEVER.xMin);
      const c = clamp((x * x + LEVER.crankR * LEVER.crankR - LEVER.rodL * LEVER.rodL) / (2 * x * LEVER.crankR), -1, 1);
      const phi = Math.acos(c);
      const d0 = phi - Math.PI;
      const delta = (stage.gearIndex % 2 === 0 ? 1 : -1) * (gears[0].z / gear.z) * d0;
      const psiNow = gear.phase + delta;
      // cam lift law at this psi (same window mapping as evaluate)
      const tWin = clamp((psiNow - stage.psiStart) / (stage.psiEnd - stage.psiStart), 0, 1);
      const y = stage.Y * tWin;
      const C = pv(stage.C0.x + y * stage.a.x, stage.C0.y + y * stage.a.y);
      // into gear-local frame: rotate world delta by -psiNow about O
      const dx = C.x - gear.center.x, dy = C.y - gear.center.y;
      const qx = dx * Math.cos(-psiNow) - dy * Math.sin(-psiNow);
      const qy = dx * Math.sin(-psiNow) + dy * Math.cos(-psiNow);
      pts.push(pv(qx, qy));
    }
    return pts;
  }

  return {
    TAU, D2R, R2D, clamp, lerp, mod, angDiff, pdist, pv,
    circleIntersections, solveSliderCrank: (x) => Math.acos(clamp(
      (x * x + LEVER.crankR * LEVER.crankR - LEVER.rodL * LEVER.rodL) / (2 * x * LEVER.crankR), -1, 1)),
    WORLD, LEVER, GEAR_DEFS, STAGE_DEFS, LATCH,
    buildModel() {
      const m = buildModel();
      // replace placeholder grooves with correctly sampled ones
      m.stages.forEach((s, i) => { m.stages[i].groove = buildGrooveForStage(s, m.gears); });
      return m;
    },
    evaluate,
    gearPsiAt,
  };
});
