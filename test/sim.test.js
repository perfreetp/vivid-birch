import {
  createState, step, metrics, Timeline, STEP, STAGES, criticalRpm,
} from '../src/sim.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ FAIL:', msg); }
};

// 1. 体积守恒
{
  const s = createState(42);
  const v0 = s.volume;
  for (let p = 0; p < 100 && !s.collapsed; p += STEP) step(s, STEP, 40, 60);
  const m = metrics(s);
  ok(Math.abs(m.volume - v0) / v0 < 0.02, `体积守恒偏差=${((m.volume - v0) / v0 * 100).toFixed(2)}%`);
}

// 2. 转速越高,外扩越快、壁厚越薄(取开孔后、未塌陷的稳定窗口)
{
  const run = (rpm) => {
    const s = createState(7);
    const tl = new Timeline(7);
    tl.seek(s, 88, rpm, 60);
    return metrics(s);
  };
  const low = run(20), high = run(70);
  ok(high.maxR > low.maxR, `高转速外扩更大 (${low.maxR.toFixed(1)} -> ${high.maxR.toFixed(1)})`);
  ok(high.thickness < low.thickness, `高转速壁厚更薄 (${low.thickness.toFixed(1)} -> ${high.thickness.toFixed(1)})`);
}

// 3. 干泥:拉高先出现裂纹(裂纹先于塌陷出现)
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 64, 60, 8);
  ok(s.cracks.length > 0, `干泥在 p=${s.p} 出现 ${s.cracks.length} 条裂纹`);
  const maxSev = Math.max(...s.cracks.map((c) => c.severity));
  ok(maxSev > 0.02 && !s.collapsed, `裂纹增长(severity=${maxSev.toFixed(2)})且尚未塌陷`);
}

// 4. 干泥继续拉高最终塌陷
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 100, 60, 8);
  ok(s.collapsed, '干泥极端工况最终塌陷');
}

// 5. 湿泥:应力超过屈服极限直接塌(裂纹不明显)
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 100, 100, 100);
  ok(s.collapsed, '湿泥高转速屈服塌陷');
  ok(s.preCollapse && s.preCollapse.H > s.H, `湿泥在完工前塌陷(塌前 H=${s.preCollapse.H.toFixed(1)} → ${s.H.toFixed(1)})`);
}

// 6. 温和工况不塌
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 100, 30, 55);
  ok(!s.collapsed, '温和工况全程稳定');
  ok(s.cracks.length === 0, '温和工况无裂纹');
}

// 7. 临界预置:rpm 再高一点就塌
{
  const s = createState(7);
  const tl = new Timeline(7);
  tl.seek(s, 90, 30, 55); // 先温和推到收口前
  const rc = criticalRpm(s, 55);
  const safe = createState(7);
  const tl2 = new Timeline(7);
  tl2.seek(safe, 90, 30, 55);
  tl2.markControlChange(safe);
  tl2.seek(safe, 100, rc - 3, 55);
  ok(!safe.collapsed, `临界预置 rpm=${(rc - 3).toFixed(1)} 时不塌`);

  const danger = createState(7);
  const tl3 = new Timeline(7);
  tl3.seek(danger, 90, 30, 55);
  tl3.markControlChange(danger);
  tl3.seek(danger, 100, rc + 3, 55);
  ok(danger.collapsed, `转速 +6 (${(rc + 3).toFixed(1)}) 触发塌陷`);
}

// 8. 回拖:形状/壁厚/裂纹位置精确复原
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 70, 65, 15);
  const fwd = {
    H: s.H,
    rings: s.rings.map((g) => ({ ...g })),
    cracks: s.cracks.map((c) => ({ ...c })),
    t: metrics(s).thickness,
  };
  ok(fwd.cracks.length > 0, '前推产生裂纹用于对比');
  tl.seek(s, 92, 65, 15);
  tl.seek(s, 70, 65, 15);
  const back = {
    H: s.H,
    rings: s.rings.map((g) => ({ ...g })),
    cracks: s.cracks.map((c) => ({ ...c })),
    t: metrics(s).thickness,
  };
  let ringDiff = 0, crackDiff = 0;
  for (let i = 0; i < fwd.rings.length; i++) {
    ringDiff = Math.max(ringDiff, Math.abs(fwd.rings[i].r - back.rings[i].r));
  }
  ok(ringDiff < 1e-9, `回退后轮廓完全复原 (maxDiff=${ringDiff})`);
  ok(Math.abs(fwd.t - back.t) < 1e-9, '回退后壁厚完全复原');
  ok(back.cracks.length === fwd.cracks.length, '回退后裂纹数量复原');
  if (fwd.cracks.length) {
    for (const c of fwd.cracks) {
      const b = back.cracks.find((x) => x.ring === c.ring);
      if (!b || Math.abs(b.angle - c.angle) > 1e-12 || Math.abs(b.severity - c.severity) > 1e-12) crackDiff++;
    }
  }
  ok(crackDiff === 0, '回退后裂纹位置与严重度复原');
}

// 9. 控制分叉:改参数后前推重算,回拖历史被替换
{
  const s = createState(42);
  const tl = new Timeline(42);
  tl.seek(s, 60, 30, 55);
  tl.markControlChange(s);
  tl.seek(s, 80, 95, 55);
  ok(s.collapsed, '分叉后高转速在新分支塌陷');
  tl.seek(s, 50, 90, 55); // 回到分叉点之前(旧历史仍在)
  ok(!s.collapsed, '分叉点之前的历史仍可回退');
}

// 10. 进度区间覆盖五个步骤
ok(STAGES.length === 5 && STAGES[0].name === '揉泥' && STAGES[4].name === '收口', '五个工艺步骤齐全');

// 11. 塌陷后回拖:中间刻度保留塌前形态与各阶段形变,不是直接复原
{
  const s = createState(7);
  const tl = new Timeline(7);
  tl.seek(s, 100, 100, 60);
  ok(s.collapsed, '极端转速下塌陷(用于回退验证)');
  const endH = s.H;
  const cIdx = s.collapseIdx;
  tl.seek(s, (cIdx - 1) * 0.25, 100, 60); // 回到塌陷触发的前一个刻度
  ok(!s.collapsed, '回到塌陷起点之前:状态为未塌陷');
  const startH = s.H;
  tl.seek(s, Math.min(100, (cIdx + 6) * 0.25), 100, 60); // 塌陷中点
  ok(s.collapsed && s.H < startH && s.H > endH - 0.01,
    `塌陷中间刻度保留过渡形态 (${startH.toFixed(1)} → ${s.H.toFixed(1)} → ${endH.toFixed(1)})`);
  tl.seek(s, 100, 100, 60);
  ok(Math.abs(s.H - endH) < 1e-9, '再次前推精确回到最终塌陷态');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
