// 模拟"测绘读入"的流域数据：由流向栅格/汇流累积量派生的树状河网。
// 实际业务中这里替换为真实测绘数据解析；接口保持一致：
//   segs[]（河段折线/拓扑/汇流累积量/Strahler 级/高程）、raster（汇流累积量栅格）、
//   runs（命名河段）、dangers（险工段）、bbox、defaultThresholds。

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAME_PRE = ['青', '白', '赤', '苍', '碧', '清', '松', '梧', '石', '龙', '云', '雾', '金', '银', '玉', '双', '九', '百', '黑', '黄', '芦', '桃',
  '滦', '洮', '汾', '渭', '漳', '洹', '淇', '泗', '沂', '沭', '汶', '涪', '嘉陵', '沅', '澧', '资', '湘', '赣', '鄱', '修', '信', '抚', '饶', '渠',
  '濯', '湟', '洮', '湑', '潕', '溆', '辰', '酉', '巫', '梅', '汀', '沙', '富', '建', '霍', '淠', '史', '沣', '涝', '潏', '滈', '栎', '阳', '阴'];
const NAME_MID = ['溪', '河', '川', '水', '沟', '涧', '港', '渠'];
const DANGER_REASON = ['迎流顶冲', '岸坡崩塌', '堤脚淘刷', '弯道环流', '历史溃口段', '卡口壅水'];

// 迭代式生成（显式父指针，便于回填 down/up 拓扑）
export function generate() {
  const rand = mulberry32(20261201);
  const TARGET = 30000;
  const MIN_LEN = 240;
  const segs = [];

  function addSeg(x, y, angle, len, z0, parentId) {
    const id = segs.length;
    const pts = [];
    const n = 5;
    const step = len / (n - 1);
    let cx = x, cy = y, ca = angle;
    for (let i = 0; i < n; i++) {
      pts.push({ x: cx, y: cy });
      ca += (rand() - 0.5) * 0.55;
      cx += Math.sin(ca) * step;
      cy -= Math.cos(ca) * step;
    }
    const slope = 0.0015 + rand() * 0.0085;
    const seg = {
      id, pts, up: [], down: parentId == null ? -1 : parentId,
      len, z0, z1: z0 + len * slope,
      x1: cx, y1: cy, endAngle: ca,
      order: 1, acc: 1, name: null, danger: null
    };
    segs.push(seg);
    if (parentId != null) segs[parentId].up.push(id);
    return seg;
  }

  // 广度优先生长：达到条数上限时各分支深度均衡
  const queue = [{ x: 0, y: 0, angle: 0, len: 9500, z0: 0, parent: null }];
  let qi = 0;
  while (qi < queue.length && segs.length < TARGET) {
    const it = queue[qi++];
    const seg = addSeg(it.x, it.y, it.angle, it.len * (0.85 + rand() * 0.3), it.z0, it.parent);
    if (segs.length >= TARGET) break;
    const childLen = seg.len * (0.72 + rand() * 0.14);
    if (childLen < MIN_LEN) continue;
    const two = rand() < 0.88;
    const spread = 0.35 + rand() * 0.5;
    if (two) {
      queue.push({ x: seg.x1, y: seg.y1, angle: seg.endAngle - spread, len: childLen * (0.9 + rand() * 0.2), z0: seg.z1, parent: seg.id });
      queue.push({ x: seg.x1, y: seg.y1, angle: seg.endAngle + spread, len: childLen * (0.9 + rand() * 0.2), z0: seg.z1, parent: seg.id });
    } else {
      queue.push({ x: seg.x1, y: seg.y1, angle: seg.endAngle + (rand() - 0.5) * 0.5, len: childLen, z0: seg.z1, parent: seg.id });
    }
  }

  // Strahler 分级 + 汇流累积量（子河段 id 恒大于父河段，倒序一遍即可）
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    if (s.up.length === 0) { s.order = 1; s.acc = 1; continue; }
    let m = 0, c = 0, acc = 1;
    for (const u of s.up) {
      const us = segs[u];
      acc += us.acc;
      if (us.order > m) { m = us.order; c = 1; }
      else if (us.order === m) c++;
    }
    s.order = c >= 2 ? m + 1 : m;
    s.acc = acc;
  }

  // 流域范围
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) for (const p of s.pts) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  const mx = (x1 - x0) * 0.04, my = (y1 - y0) * 0.04;
  const bbox = { x0: x0 - mx, y0: y0 - my, x1: x1 + mx, y1: y1 + my };
  bbox.w = bbox.x1 - bbox.x0;
  bbox.h = bbox.y1 - bbox.y0;
  bbox.cx = (bbox.x0 + bbox.x1) / 2;
  bbox.cy = (bbox.y0 + bbox.y1) / 2;

  // 命名河段：order>=3 的连续同等级河段串成一个 run
  const usedNames = new Set();
  const runs = [];
  const segRun = new Array(segs.length).fill(-1);
  let nameIdx = 0;
  function nextName(order) {
    for (let k = 0; k < 2000; k++) {
      const p1 = NAME_PRE[Math.floor(rand() * NAME_PRE.length)];
      // 高等级用江/河；两字名 + 后缀提供更足的组合空间
      const mid = order >= 6 ? '江' : order >= 4 ? '河' : NAME_MID[Math.floor(rand() * NAME_MID.length)];
      let nm;
      if (rand() < 0.45) nm = p1 + mid;
      else nm = p1 + NAME_PRE[Math.floor(rand() * NAME_PRE.length)] + mid;
      if (!usedNames.has(nm)) { usedNames.add(nm); return nm; }
    }
    return '未名河' + nameIdx++;
  }
  for (const s of segs) {
    if (s.order < 3) continue;
    const isHead = s.up.every(u => segs[u].order < s.order);
    if (!isHead) continue;
    // 向下游走，直到等级变化或到出口
    const chain = [];
    let cur = s.id;
    while (cur !== -1 && segs[cur].order === s.order) { chain.push(cur); cur = segs[cur].down; }
    if (chain.length < 2 && s.order < 4) continue;
    const name = nextName(s.order);
    const runIdx = runs.length;
    let maxAcc = 0, totalLen = 0;
    const allPts = [];
    for (const cid of chain) {
      const cs = segs[cid];
      cs.name = name;
      segRun[cid] = runIdx;
      if (cs.acc > maxAcc) maxAcc = cs.acc;
      totalLen += cs.len;
      for (let j = cs.pts.length - 1; j >= 0; j--) allPts.push(cs.pts[j]); // 上游→下游
    }
    runs.push({ name, segs: chain, order: s.order, maxAcc, len: totalLen, anchor: allPts[Math.floor(allPts.length / 2)] });
  }

  // 险工段：高等级河段中按间距抽选
  const cand = segs.filter(s => s.order >= 4).sort((a, b) => b.acc - a.acc);
  const dangers = [];
  for (const s of cand) {
    if (dangers.length >= 24) break;
    const mid = s.pts[2];
    if (dangers.some(d => {
      const dm = segs[d.segId].pts[2];
      const dx = dm.x - mid.x, dy = dm.y - mid.y;
      return dx * dx + dy * dy < 6000 * 6000;
    })) continue;
    const d = {
      segId: s.id,
      name: `第${dangers.length + 1}号险工段`,
      reason: DANGER_REASON[Math.floor(rand() * DANGER_REASON.length)],
      river: s.name || '干流'
    };
    s.danger = d;
    dangers.push(d);
  }

  // 汇流累积量栅格 + 流向栅格（模拟测绘读入成果）
  const GW = 220, GH = 160;
  const racc = new Float32Array(GW * GH);
  const rdir = new Float32Array(GW * GH).fill(-1);
  for (const s of segs) {
    for (const p of s.pts) {
      const gx = Math.min(GW - 1, Math.max(0, Math.floor((p.x - bbox.x0) / bbox.w * GW)));
      const gy = Math.min(GH - 1, Math.max(0, Math.floor((p.y - bbox.y0) / bbox.h * GH)));
      racc[gy * GW + gx] += s.acc;
      rdir[gy * GW + gx] = s.endAngle;
    }
  }
  const raster = { w: GW, h: GH, acc: racc, dir: rdir };

  // 空间索引（点击拾取）
  const CELL = 2000;
  const grid = new Map();
  for (const s of segs) {
    for (const p of s.pts) {
      const k = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL);
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      if (arr[arr.length - 1] !== s.id) arr.push(s.id);
    }
  }
  function distToSeg(px, py, s) {
    let best = Infinity;
    const pts = s.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y;
      const dx = bx - ax, dy = by - ay;
      const L2 = dx * dx + dy * dy || 1;
      let t = ((px - ax) * dx + (py - ay) * dy) / L2;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      const d2 = ex * ex + ey * ey;
      if (d2 < best) best = d2;
    }
    return best;
  }
  function nearest(px, py, tol) {
    const r = Math.ceil(tol / CELL);
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    let bestId = -1, bestD = tol * tol;
    for (let ix = cx - r; ix <= cx + r; ix++) for (let iy = cy - r; iy <= cy + r; iy++) {
      const arr = grid.get(ix + ',' + iy);
      if (!arr) continue;
      for (const id of arr) {
        const d2 = distToSeg(px, py, segs[id]);
        if (d2 < bestD) { bestD = d2; bestId = id; }
      }
    }
    return bestId;
  }

  // 默认分级阈值：取 Strahler 2~5 级河段汇流累积量中位数
  const byOrder = { 2: [], 3: [], 4: [], 5: [] };
  for (const s of segs) if (byOrder[s.order]) byOrder[s.order].push(s.acc);
  const med = a => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : 10;
  const t = [med(byOrder[2]), med(byOrder[3]), med(byOrder[4]), med(byOrder[5])];
  for (let i = 1; i < 4; i++) t[i] = Math.max(t[i], Math.ceil(t[i - 1] * 1.3) + 1);
  const defaultThresholds = t;

  const maxAcc = segs[0].acc;

  return { segs, runs, segRun, dangers, raster, bbox, defaultThresholds, maxAcc, nearest };
}
