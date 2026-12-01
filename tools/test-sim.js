/* tools/test-sim.js — 无头仿真验证：不穿模、路口错身、窄巷会车、默认巡游 */
const path = require('path');
const World = require(path.join(__dirname, '..', 'js', 'world.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));

function makeMonster(spec) {
  return Object.assign({
    index: 0, id: 'm', name: '兽', color: '#fff',
    r: 20, cruise: 60,
    pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 },
    heading: 0, speed: 0, walkPhase: 0,
    path: [], wp: 0, arrived: false,
    steerAngleDeg: 0, yawRateDeg: 0, clearance: 999,
    nearestName: '-', mutText: '', yielding: false, stuckT: 0, status: '待机'
  }, spec);
}

function run(label, monsters, seconds, opts = {}) {
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  let minBuildGap = Infinity, minPairD = Infinity, minPairAt = 0;
  let maxSteer = 0, penetrationEvents = 0, pairOverlapEvents = 0;
  const log = [];
  const pairKey = monsters.map((m) => m.id).join('-');

  for (let s = 0; s < steps; s++) {
    const t = s * dt;
    AI.stepAll(monsters, World, dt);

    for (const m of monsters) {
      const n = World.nearestObstacle(m.pos, m.r, World.buildings);
      if (n.gap < minBuildGap) minBuildGap = n.gap;
      if (n.gap < -0.01) penetrationEvents++;
      maxSteer = Math.max(maxSteer, Math.abs(m.steerAngleDeg || 0));
    }
    for (let i = 0; i < monsters.length; i++)
      for (let k = i + 1; k < monsters.length; k++) {
        const a = monsters[i], b = monsters[k];
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
        if (d < minPairD) { minPairD = d; minPairAt = t; }
        if (d < a.r + b.r - 0.05) pairOverlapEvents++;
      }
    if (opts.trace && s % 30 === 0) {
      log.push(`t=${t.toFixed(1)} ` + monsters.map((m) =>
        `${m.id}(${m.pos.x.toFixed(0)},${m.pos.y.toFixed(0)}) h=${(m.heading * 180 / Math.PI).toFixed(0)} sp=${m.speed.toFixed(0)} st=${m.status} gap=${m.clearance.toFixed(1)} steer=${(m.steerAngleDeg || 0).toFixed(0)}`
      ).join(' | '));
    }
  }

  console.log(`\n===== ${label} (${seconds}s) =====`);
  console.log(`最小建筑净间距: ${minBuildGap.toFixed(2)} u  (穿透帧事件 ${penetrationEvents})`);
  console.log(`怪兽最小中心距: ${minPairD.toFixed(2)} u @ t=${minPairAt.toFixed(1)}s  (重叠帧事件 ${pairOverlapEvents}, 半径和=${monsters[0].r + monsters[1]?.r || 40})`);
  console.log(`最大转向需求角: ${maxSteer.toFixed(1)}°`);
  for (const m of monsters) {
    console.log(`  ${m.id} 终态: pos=(${m.pos.x.toFixed(0)},${m.pos.y.toFixed(0)}) pathLen=${m.path.length} arrived=${m.arrived} status=${m.status} mut="${m.mutText}"`);
  }
  if (log.length) console.log(log.join('\n'));
  return { minBuildGap, minPairD, penetrationEvents, pairOverlapEvents };
}

/* 场景 1：默认四条巡游路线 45s */
{
  const smooth = (ids) => World.smoothPath(World.nodePoints(ids));
  const specs = [
    { id: 'm1', name: '蓝砣', index: 0, color: '#4fa3e3', cruise: 58, pos: { ...World.nodes.nW_N }, heading: Math.PI / 2, path: smooth(World.presetRoutes.m1) },
    { id: 'm2', name: '橙角', index: 1, color: '#f4a259', cruise: 62, pos: { ...World.nodes.nH_END }, heading: Math.PI, path: smooth(World.presetRoutes.m2) },
    { id: 'm3', name: '绿芽', index: 2, color: '#7cc576', cruise: 55, pos: { ...World.nodes.nV_N }, heading: Math.PI / 2, path: smooth(World.presetRoutes.m3) },
    { id: 'm4', name: '紫豆', index: 3, color: '#b18ae0', cruise: 60, pos: { ...World.nodes.nW_H }, heading: 0, path: smooth(World.presetRoutes.m4) }
  ];
  const ms = specs.map(makeMonster);
  run('默认巡游（4 兽，含窄巷与路口）', ms, 45, { trace: true });
}

/* 场景 2：路口十字交叉错身（蓝西→东，橙北→南），自带轨迹统计 */
{
  const blue = makeMonster({ id: 'blue', name: '蓝砣', index: 0, cruise: 64, pos: { x: 330, y: 430 }, heading: 0, path: [{ x: 640, y: 430 }, { x: 900, y: 430 }, { x: 1180, y: 430 }] });
  const orange = makeMonster({ id: 'orange', name: '橙角', index: 1, cruise: 64, pos: { x: 640, y: 168 }, heading: Math.PI / 2, path: [{ x: 640, y: 430 }, { x: 640, y: 690 }] });
  const ms = [blue, orange];
  const dt = 1 / 60, seconds = 16;
  let minBuildGap = Infinity, minPairD = Infinity, minPairAt = 0, penEvents = 0, overlap = 0, maxSteer = 0;
  let blueYmin = 999, blueYmax = -999, orangeXmin = 999, orangeXmax = -999;
  let lockRun = 0, maxLock = 0;
  const trace = [];
  for (let s = 0; s < Math.round(seconds / dt); s++) {
    const t = s * dt;
    AI.stepAll(ms, World, dt);
    for (const m of ms) {
      const n = World.nearestObstacle(m.pos, m.r, World.buildings);
      minBuildGap = Math.min(minBuildGap, n.gap);
      if (n.gap < -0.01) penEvents++;
      maxSteer = Math.max(maxSteer, Math.abs(m.steerAngleDeg || 0));
    }
    const d = Math.hypot(blue.pos.x - orange.pos.x, blue.pos.y - orange.pos.y);
    if (d < minPairD) { minPairD = d; minPairAt = t; }
    if (d < 40 - 0.05) overlap++;
    if (d < 42) { lockRun++; maxLock = Math.max(maxLock, lockRun); } else lockRun = 0;
    blueYmin = Math.min(blueYmin, blue.pos.y); blueYmax = Math.max(blueYmax, blue.pos.y);
    orangeXmin = Math.min(orangeXmin, orange.pos.x); orangeXmax = Math.max(orangeXmax, orange.pos.x);
    if (s % 20 === 0) trace.push(`t=${t.toFixed(1)} B(${blue.pos.x.toFixed(0)},${blue.pos.y.toFixed(0)}) h=${(blue.heading*180/Math.PI).toFixed(0)} st=${blue.status} ste=${(blue.steerAngleDeg||0).toFixed(0)} | O(${orange.pos.x.toFixed(0)},${orange.pos.y.toFixed(0)}) h=${(orange.heading*180/Math.PI).toFixed(0)} st=${orange.status} ste=${(orange.steerAngleDeg||0).toFixed(0)} | d=${d.toFixed(0)}`);
  }
  console.log(`\n===== 路口十字错身 (${seconds}s) =====`);
  console.log(trace.join('\n'));
  console.log(`最小建筑净间距: ${minBuildGap.toFixed(2)} (穿透帧 ${penEvents})`);
  console.log(`怪兽最小中心距: ${minPairD.toFixed(2)} @t=${minPairAt.toFixed(1)} (重叠帧 ${overlap})`);
  console.log(`贴锁(<42u)最长持续: ${(maxLock * dt).toFixed(2)}s`);
  console.log(`最大转向角: ${maxSteer.toFixed(1)}°`);
  console.log(`蓝兽 y 范围 [${blueYmin.toFixed(1)}, ${blueYmax.toFixed(1)}]（基线430，偏移 ${(blueYmax-430).toFixed(1)}/${(blueYmin-430).toFixed(1)}）`);
  console.log(`橙兽 x 范围 [${orangeXmin.toFixed(1)}, ${orangeXmax.toFixed(1)}]（基线640，偏移 ${(orangeXmin-640).toFixed(1)}/${(orangeXmax-640).toFixed(1)}）`);
  const passed = (blue.arrived || blue.pos.x > 780) && (orange.arrived || orange.pos.y > 560);
  console.log(`两兽均通过路口: ${passed}（蓝 arrived=${blue.arrived} pos=(${blue.pos.x.toFixed(0)},${blue.pos.y.toFixed(0)})；橙 arrived=${orange.arrived} pos=(${orange.pos.x.toFixed(0)},${orange.pos.y.toFixed(0)})）`);
  console.log(`蓝互避文本: ${blue.mutText}`);
  console.log(`橙互避文本: ${orange.mutText}`);
  if (penEvents || overlap || !passed) process.exitCode = 1;
}

/* 场景 3：窄巷对头会车（蓝西→东，紫东→西，窄巷净宽 56） */
{
  const blue = makeMonster({ id: 'blue', name: '蓝砣', index: 0, cruise: 58, pos: { x: 212, y: 254 }, heading: 0, path: World.smoothPath([{ x: 396, y: 254 }, { x: 640, y: 254 }, { x: 640, y: 430 }]) });
  const purple = makeMonster({ id: 'purple', name: '紫豆', index: 2, cruise: 58, pos: { x: 588, y: 254 }, heading: Math.PI, path: World.smoothPath([{ x: 396, y: 254 }, { x: 170, y: 254 }]) });
  const r = run('窄巷对头会车', [blue, purple], 30, { trace: true });
  const bothThrough = (blue.arrived || blue.pos.x > 620) && (purple.arrived || purple.pos.x < 200);
  console.log(`[窄巷] 两兽均通过窄巷: ${bothThrough}（蓝 arrived=${blue.arrived} x=${blue.pos.x.toFixed(0)}; 紫 arrived=${purple.arrived} x=${purple.pos.x.toFixed(0)}）`);
  if (r.penetrationEvents || r.pairOverlapEvents || !bothThrough) process.exitCode = 1;
}

/* 场景 4：拖拽目标规划路由 */
{
  const m = makeMonster({ id: 'm1', name: '蓝砣', index: 0, cruise: 60, pos: { x: 170, y: 110 }, heading: Math.PI / 2 });
  const goal = World.sanitizeGoal({ x: 640, y: 430 }, m.r).p;
  m.path = World.planRoute(m.pos, goal, m.r);
  console.log('\n===== 拖拽路由 =====');
  console.log('目标:', goal, '航点:', JSON.stringify(m.path));
  run('拖拽到路口', [m], 30);
}
