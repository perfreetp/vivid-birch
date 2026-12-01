/* Numerical validation for js/kinematics.js — run: node tools/check.cjs */
const K = require('../js/kinematics.js');

const m = K.buildModel();
const { gears, stages, LEVER } = m;
let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.log('  FAIL:', msg); } };

console.log('== gear train ==');
for (const g of gears) {
  console.log(`  ${g.id} z=${g.z} r=${g.rPitch} center=(${g.center.x.toFixed(1)},${g.center.y.toFixed(1)}) phase=${(K.mod(g.phase, K.TAU) * K.R2D).toFixed(1)}°`);
}
console.log('lever x range', LEVER.xMin, LEVER.xMax, 's=', LEVER.s);

console.log('\n== stage synthesis ==');
for (const s of stages) {
  console.log(`  ${s.key} -> ${gears[s.gearIndex].id}: ell=${s.ell.toFixed(1)} Y=${s.Y.toFixed(1)} ` +
    `C0=(${s.C0.x.toFixed(0)},${s.C0.y.toFixed(0)}) a=(${s.a.x.toFixed(2)},${s.a.y.toFixed(2)}) ` +
    `rho=${s.rho.toFixed(0)} r1=${s.r1.toFixed(0)} cost=${s.cost.toFixed(1)}${s.fallback ? ' FALLBACK!' : ''} groovePts=${s.groove.length}`);
  ok(!s.fallback, `${s.key} used fallback synthesis`);
  ok(s.groove.length > 50, `${s.key} groove too short`);
}

// Sample the whole sequence.
const N = 200;
let prevStatus = {};
const firstMove = {};
const maxClosureErr = { rod: 0, link: 0, pinR: 0 };
const meshErrMax = 0;
let meshWorst = 0;

for (let k = 0; k <= N; k++) {
  const u = k / N;
  const st = m.evaluate(u);

  // 1) lever rod closure Q-A0 == rodL
  const dRod = Math.abs(K.pdist(st.lever.Q, st.lever.A0) - LEVER.rodL);
  maxClosureErr.rod = Math.max(maxClosureErr.rod, dRod);

  // 2) gear ratio + direction vs input delta
  const d0 = st.gears[0].deltaDeg;
  for (let i = 1; i < st.gears.length; i++) {
    const g = st.gears[i];
    const expect = (i % 2 === 0 ? 1 : -1) * (gears[0].z / gears[i].z) * d0;
    ok(Math.abs(g.deltaDeg - expect) < 1e-6, `ratio mismatch ${g.id} at u=${u}`);
  }

  // 3) mesh tooth-gap complement at every contact (phase invariant)
  for (let i = 0; i < gears.length - 1; i++) {
    const a = st.gears[i], b = st.gears[i + 1];
    const beta = gears[i + 1].segRad;
    const qA = K.mod((beta - a.psi) / a.p, 1);
    const qB = K.mod((beta + Math.PI - b.psi) / b.p, 1);
    const err = Math.abs(K.mod(qA + qB - 0.5 + 0.5, 1) - 0); // distance to 0.5 mod 1
    const e = Math.min(Math.abs(qA + qB - 0.5), 1 - Math.abs(qA + qB - 0.5));
    meshWorst = Math.max(meshWorst, e);
  }

  // 4) stage linkage closures + status sequencing
  for (const s of st.stages) {
    if (!s.B) { ok(false, `${s.key} no linkage solution at u=${u}`); continue; }
    maxClosureErr.link = Math.max(maxClosureErr.link, Math.abs(K.pdist(s.C, s.B) - s.ell));
    maxClosureErr.pinR = Math.max(maxClosureErr.pinR, Math.abs(K.pdist(s.P, s.B) - s.b));
    if (s.status === 'moving' && firstMove[s.key] === undefined) firstMove[s.key] = u;
    if (u === 0) ok(s.status === 'locked', `${s.key} should be locked at u=0, got ${s.status}`);
  }
  prevStatus = st.stages;
}

// End state: every stage at deployed angle + end latch.
const end = m.evaluate(1);
console.log('\n== endpoint u=1 ==');
for (const s of end.stages) {
  const target = stages.find((x) => x.key === s.key);
  const errDeg = Math.abs(K.angDiff(s.phi, target.d) * K.R2D);
  console.log(`  ${s.key}: phi=${(s.phi * K.R2D).toFixed(1)}° target=${(target.d * K.R2D).toFixed(1)}° err=${errDeg.toFixed(2)}° ` +
    `status=${s.status} homeIns=${s.homeInsert.toFixed(2)} endIns=${s.endInsert.toFixed(2)}`);
  ok(errDeg < 1.0, `${s.key} endpoint phi error ${errDeg}°`);
  ok(s.endLocked, `${s.key} end latch not locked at u=1`);
}

console.log('\n== sequence onset (first moving u) ==');
for (const key of Object.keys(firstMove)) console.log(`  ${key}: u=${firstMove[key].toFixed(3)}`);
const order = Object.keys(firstMove).map((k) => [k, firstMove[k]]).sort((a, b) => a[1] - b[1]);
console.log('  order:', order.map(([k, u]) => `${k}@${u.toFixed(2)}`).join(' -> '));
for (let i = 1; i < order.length; i++) ok(order[i][1] >= order[i - 1][1] - 0.02, 'stage order not sequential');

// Cam groove contact check: runtime roller-local point vs groove polyline.
console.log('\n== cam groove contact ==');
for (const st of m.stages) {
  let worst = 0;
  for (let k = 0; k <= 100; k++) {
    const u = k / 100;
    const ev = m.evaluate(u);
    const s = ev.stages.find((x) => x.key === st.key);
    const g = ev.gears[st.gearIndex];
    const dx = s.C.x - g.center.x, dy = s.C.y - g.center.y;
    const qx = dx * Math.cos(-g.psi) - dy * Math.sin(-g.psi);
    const qy = dx * Math.sin(-g.psi) + dy * Math.cos(-g.psi);
    let best = Infinity;
    for (let i = 0; i < st.groove.length - 1; i++) {
      const a = st.groove[i], b = st.groove[i + 1];
      const d = pointSegDist(qx, qy, a.x, a.y, b.x, b.y);
      if (d < best) best = d;
    }
    worst = Math.max(worst, best);
  }
  console.log(`  ${st.key}: max roller-groove deviation=${worst.toFixed(3)} units`);
  ok(worst < 1.0, `${st.key} cam groove mismatch ${worst}`);
}

console.log('\n== closure errors (max) ==');
console.log('  lever rod:', maxClosureErr.rod.toExponential(2));
console.log('  stage rod :', maxClosureErr.link.toExponential(2));
console.log('  panel arm :', maxClosureErr.pinR.toExponential(2));
console.log('  mesh phase worst deviation from tooth/gap complement:', meshWorst.toExponential(2), 'cycles');
ok(maxClosureErr.rod < 1e-6, 'lever rod closure');
ok(maxClosureErr.link < 1e-6, 'stage rod closure');
ok(maxClosureErr.pinR < 1e-6, 'panel arm closure');
ok(meshWorst < 1e-6, 'mesh phase');

function pointSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);
