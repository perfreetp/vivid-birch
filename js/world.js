/* world.js — 微缩街道沙盘数据 + 几何/路径图工具（无渲染依赖，可在 Node 中测试） */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.World = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const W = 1280, H = 800;
  const UNIT_CM = 2; // 1 世界单位 ≈ 2 cm（微缩比例）

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
    r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  /* ---------- 道路沥青面（可行驶走廊） ---------- */
  const roads = [
    { id: 'H', name: '中央大道', x: 40, y: 372, w: 1200, h: 116 },   // 东西主干道 y 中心 430，半宽 58
    { id: 'V', name: '中山路',   x: 582, y: 40,  w: 116, h: 720 },   // 南北主干道 x 中心 640，半宽 58
    { id: 'W', name: '西街',     x: 128, y: 80,  w: 84,  h: 640 },   // 西侧街 x 中心 170，半宽 42
    { id: 'A', name: '窄巷',     x: 200, y: 226, w: 392, h: 56 }     // 预置窄巷 y 中心 254，半宽 28（净宽 56）
  ];

  /* 人行道/路缘带（比沥青外扩） */
  const sidewalks = [
    { x: 28,  y: 360, w: 1224, h: 140 },
    { x: 570, y: 28,  w: 140,  h: 744 },
    { x: 116, y: 68,  w: 108,  h: 664 },
    { x: 188, y: 214, w: 416,  h: 80 }
  ];

  /* ---------- 楼群（碰撞障碍 = 屋顶 footprint） ---------- */
  const B = (id, name, x, y, w, h, color, roof) =>
    ({ kind: 'rect', id, name, x, y, w, h, color, roof: roof || shade(color, -18) });

  const buildings = [
    // 西北：窄巷以北
    B('b01', '红砖仓库', 240, 96, 132, 104, '#e07a5f'),
    B('b02', '青灰公寓', 392, 96, 164, 104, '#7d9bb5'),
    // 西北：窄巷与中央大道之间的低矮铺面
    B('b03', '巷口咖啡', 240, 308, 120, 40, '#f2cc8f', '#d9b273'),
    B('b04', '旧书店',   380, 308, 176, 40, '#c98bb9', '#a96f9b'),
    // 西街以西
    B('b05', '西塔',     36, 100, 68, 240, '#81b29a'),
    B('b06', '西楼',     36, 520, 68, 184, '#e9c46a'),
    // 东北
    B('b07', '绿顶写字楼', 736, 96, 170, 104, '#81b29a'),
    B('b08', '赭石商厦',   926, 96, 204, 104, '#e07a5f'),
    B('b09', '街角面包房', 736, 308, 170, 40, '#f2cc8f', '#d9b273'),
    B('b10', '蓝调琴行',   926, 308, 204, 40, '#7d9bb5'),
    // 东缘
    B('b11', '东阁北', 1150, 96, 94, 252, '#90a955'),
    B('b12', '东阁南', 1150, 520, 94, 184, '#c98bb9'),
    // 西南
    B('b13', '南仓甲', 240, 516, 160, 144, '#d98e6a'),
    B('b14', '南仓乙', 420, 516, 136, 144, '#6d8ea0'),
    B('b15', '矮铺西', 240, 684, 140, 64, '#e9c46a'),
    B('b16', '矮铺东', 400, 684, 156, 64, '#81b29a'),
    // 东南
    B('b17', '南楼甲', 736, 516, 170, 144, '#7d9bb5'),
    B('b18', '南楼乙', 926, 516, 204, 144, '#e07a5f'),
    B('b19', '修车铺', 736, 684, 170, 64, '#c98bb9'),
    B('b20', '杂货铺', 926, 684, 204, 64, '#f2cc8f', '#d9b273')
  ];

  /* ---------- 路灯（纯装饰，位于路缘人行道上） ---------- */
  const lamps = [
    { x: 268, y: 364 }, { x: 470, y: 364 }, { x: 820, y: 364 }, { x: 1040, y: 364 },
    { x: 268, y: 496 }, { x: 470, y: 496 }, { x: 820, y: 496 }, { x: 1040, y: 496 },
    { x: 576, y: 150 }, { x: 576, y: 610 }, { x: 704, y: 150 }, { x: 704, y: 610 },
    { x: 330, y: 220 }, { x: 470, y: 288 }
  ];

  /* ---------- 街道中心线路径图 ---------- */
  const nodes = {
    nW_N:  { x: 170, y: 110, label: '西街北口' },
    nW_AL: { x: 170, y: 254, label: '西街·窄巷口' },
    nAL_M: { x: 396, y: 254, label: '窄巷中段' },
    nAL_E: { x: 640, y: 254, label: '窄巷东口' },
    nV_N:  { x: 640, y: 120, label: '中山路北口' },
    nF:    { x: 640, y: 430, label: '十字路口' },
    nV_S:  { x: 640, y: 690, label: '中山路南口' },
    nW_H:  { x: 170, y: 430, label: '西街·大道口' },
    nH_W:  { x: 396, y: 430, label: '大道西段' },
    nH_E:  { x: 900, y: 430, label: '大道东段' },
    nH_END:{ x: 1180, y: 430, label: '大道东端' }
  };

  const edges = [
    ['nW_N', 'nW_AL'],
    ['nW_AL', 'nW_H'],
    ['nW_AL', 'nAL_M'],
    ['nAL_M', 'nAL_E'],
    ['nAL_E', 'nV_N'],
    ['nAL_E', 'nF'],
    ['nF', 'nV_S'],
    ['nW_H', 'nH_W'],
    ['nH_W', 'nF'],
    ['nF', 'nH_E'],
    ['nH_E', 'nH_END']
  ];

  /* 预置巡游路线（节点 id 序列） */
  const presetRoutes = {
    m1: ['nW_N', 'nW_AL', 'nAL_M', 'nAL_E', 'nF', 'nH_E', 'nH_END'], // 蓝砣：穿窄巷→过路口→东行
    m2: ['nH_END', 'nH_E', 'nF', 'nV_S'],                              // 橙角：东向西过路口→南转
    m3: ['nV_N', 'nAL_E', 'nF', 'nH_W', 'nW_H', 'nW_AL'],              // 绿芽：北向南→路口→西→北
    m4: ['nW_H', 'nH_W', 'nF', 'nH_E', 'nH_END']                       // 紫豆：西向东直穿路口
  };

  /* ================= 几何工具 ================= */
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const wrapDeg = (d) => { d = ((d + 180) % 360 + 360) % 360 - 180; return d; };
  const wrapRad = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

  /** 点到矩形最近点；若点在矩形内，返回 null（由 gapInfo 处理逃逸轴） */
  function closestOnRect(p, r) {
    return { x: clamp(p.x, r.x, r.x + r.w), y: clamp(p.y, r.y, r.y + r.h) };
  }

  /**
   * 圆(center p, radius rad) 与障碍的真实间距信息。
   * gap = 圆心到障碍表面的距离 - rad（>0 未接触，<0 已穿透）。
   * q = 障碍上最近点；d = 圆心到 q 的距离。
   * inside=true 时 escape = 最小穿透方向（推出轴）。
   */
  function obstacleGap(p, rad, ob) {
    if (ob.kind === 'circle') {
      const dx = p.x - ob.x, dy = p.y - ob.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const q = { x: ob.x + (dx / d) * ob.r, y: ob.y + (dy / d) * ob.r };
      return { gap: d - ob.r - rad, d, q, nx: dx / d, ny: dy / d, inside: d < ob.r + rad };
    }
    // rect
    const q = closestOnRect(p, ob);
    const dx = p.x - q.x, dy = p.y - q.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      return { gap: d - rad, d, q, nx: dx / d, ny: dy / d, inside: false };
    }
    // 圆心在矩形内部：选穿透最浅的边作为逃逸方向
    const left = p.x - ob.x, right = ob.x + ob.w - p.x;
    const top = p.y - ob.y, bottom = ob.y + ob.h - p.y;
    const m = Math.min(left, right, top, bottom);
    let ex = 0, ey = 0;
    if (m === left) ex = -1; else if (m === right) ex = 1;
    else if (m === top) ey = -1; else ey = 1;
    return { gap: -rad, d: 0, q: { x: p.x, y: p.y }, nx: ex, ny: ey, inside: true, escapePen: m };
  }

  /** 遍历所有障碍，返回间距最小的一个 */
  function nearestObstacle(p, rad, obsList) {
    let best = null;
    for (const ob of obsList) {
      const info = obstacleGap(p, rad, ob);
      if (!best || info.gap < best.gap) best = Object.assign({ ob }, info);
    }
    return best;
  }

  /** 点到线段最近点 */
  function projectOnSegment(p, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const len2 = vx * vx + vy * vy || 1e-9;
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
    t = clamp(t, 0, 1);
    const q = { x: a.x + vx * t, y: a.y + vy * t };
    return { q, t, dist: dist(p.x, p.y, q.x, q.y) };
  }

  /* ---------- 路径图 ---------- */
  function buildGraph() {
    const adj = {};
    for (const id of Object.keys(nodes)) adj[id] = [];
    for (const [a, b] of edges) {
      const w = dist(nodes[a].x, nodes[a].y, nodes[b].x, nodes[b].y);
      adj[a].push({ id: b, w });
      adj[b].push({ id: a, w });
    }
    return adj;
  }
  const graph = buildGraph();

  /** Dijkstra 最短节点序列 */
  function routeNodeIds(startId, endId) {
    if (startId === endId) return [startId];
    const D = {}, P = {}, done = {};
    for (const id of Object.keys(nodes)) D[id] = Infinity;
    D[startId] = 0;
    while (true) {
      let cur = null, best = Infinity;
      for (const id of Object.keys(nodes)) if (!done[id] && D[id] < best) { best = D[id]; cur = id; }
      if (cur === null || cur === endId) break;
      done[cur] = true;
      for (const e of graph[cur]) {
        if (done[e.id]) continue;
        const nd = D[cur] + e.w;
        if (nd < D[e.id]) { D[e.id] = nd; P[e.id] = cur; }
      }
    }
    if (!isFinite(D[endId])) return [startId, endId];
    const seq = [endId];
    let c = endId;
    while (c !== startId) { c = P[c]; if (!c) break; seq.unshift(c); }
    return seq;
  }

  function nodePoints(ids) { return ids.map((id) => ({ x: nodes[id].x, y: nodes[id].y, id })); }

  /**
   * 折线圆角平滑：在每个内部顶点用二次贝塞尔（控制点=原拐点）插入圆弧近似采样，
   * 让怪兽以有限转弯速率平顺过弯，避免在直角处冲出/抖动。
   */
  function smoothPath(pts, R) {
    R = R || 24;
    if (!pts || pts.length < 3) return (pts || []).map((p) => ({ x: p.x, y: p.y }));
    const out = [{ x: pts[0].x, y: pts[0].y }];
    for (let i = 1; i < pts.length - 1; i++) {
      const V = pts[i], A = pts[i - 1], B = pts[i + 1];
      const dIn = dist(A.x, A.y, V.x, V.y);
      const dOut = dist(V.x, V.y, B.x, B.y);
      const r = Math.min(R, dIn * 0.45, dOut * 0.45);
      if (r < 6) { out.push({ x: V.x, y: V.y }); continue; }
      const uInX = (V.x - A.x) / dIn, uInY = (V.y - A.y) / dIn;
      const uOutX = (B.x - V.x) / dOut, uOutY = (B.y - V.y) / dOut;
      const dot = clamp(uInX * uOutX + uInY * uOutY, -1, 1);
      const ang = Math.acos(dot);
      if (ang < 0.12) { out.push({ x: V.x, y: V.y }); continue; }
      const T1x = V.x - uInX * r, T1y = V.y - uInY * r;
      const T2x = V.x + uOutX * r, T2y = V.y + uOutY * r;
      const N = 6;
      for (let k = 1; k <= N; k++) {
        const t = k / N, mt = 1 - t;
        out.push({
          x: mt * mt * T1x + 2 * mt * t * V.x + t * t * T2x,
          y: mt * mt * T1y + 2 * mt * t * V.y + t * t * T2y
        });
      }
    }
    out.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
    const ded = [];
    for (const p of out) {
      const l = ded[ded.length - 1];
      if (!l || dist(l.x, l.y, p.x, p.y) > 3) ded.push(p);
    }
    return ded;
  }

  function nearestNodeId(p) {
    let best = null, bd = Infinity;
    for (const id of Object.keys(nodes)) {
      const d = dist(p.x, p.y, nodes[id].x, nodes[id].y);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }

  /**
   * 由任意起点/目标点规划沿街道网络的折线航点。
   * 目标若落在建筑内（含包络余量），调用方应先吸附；这里仍做兜底吸附到最近节点。
   */
  function planRoute(start, goal, rad) {
    const safeGoal = { x: goal.x, y: goal.y };
    const hit = nearestObstacle(safeGoal, (rad || 20) + 4, buildings);
    if (hit && hit.gap < 0) {
      const n = nodes[nearestNodeId(safeGoal)];
      safeGoal.x = n.x; safeGoal.y = n.y;
    }
    const sId = nearestNodeId(start), gId = nearestNodeId(safeGoal);
    const ids = routeNodeIds(sId, gId);
    const pts = nodePoints(ids);
    const out = [{ x: start.x, y: start.y }];
    for (const p of pts) {
      const last = out[out.length - 1];
      if (dist(last.x, last.y, p.x, p.y) > 6) out.push({ x: p.x, y: p.y });
    }
    const last = out[out.length - 1];
    if (dist(last.x, last.y, safeGoal.x, safeGoal.y) > 10) out.push({ x: safeGoal.x, y: safeGoal.y });
    if (out.length === 1) out.push({ x: safeGoal.x, y: safeGoal.y });
    return smoothPath(out, 20);
  }

  /** 把目标点吸附到可站立位置（建筑外），返回 {p, snapped} */
  function sanitizeGoal(p, rad) {
    const r = rad || 20;
    const hit = nearestObstacle(p, r + 2, buildings);
    if (hit && hit.gap >= 0) return { p: { x: p.x, y: p.y }, snapped: false };
    // 沿“远离最近障碍”方向搜索一个安全点；找不到则吸附最近节点
    const base = hit ? hit.q : p;
    for (let step = 8; step <= 120; step += 8) {
      const q = { x: p.x + hit.nx * step, y: p.y + hit.ny * step };
      const h2 = nearestObstacle(q, r + 2, buildings);
      if (h2 && h2.gap >= 0 && q.x > 20 && q.x < W - 20 && q.y > 20 && q.y < H - 20)
        return { p: q, snapped: true };
    }
    const n = nodes[nearestNodeId(p)];
    return { p: { x: n.x, y: n.y }, snapped: true };
  }

  return {
    W, H, UNIT_CM, roads, sidewalks, buildings, lamps, nodes, edges, graph, presetRoutes,
    clamp, lerp, dist, wrapDeg, wrapRad, shade,
    closestOnRect, obstacleGap, nearestObstacle, projectOnSegment,
    routeNodeIds, nodePoints, smoothPath, nearestNodeId, planRoute, sanitizeGoal
  };
});
