/*
 * geometry.js — 特摄微缩布景日照观察台 · 真实几何核心
 *
 * 世界坐标约定（单位 = 模型米，比例自洽即可）：
 *   X 轴 = 东（屏幕大致向右）
 *   Y 轴 = 上（高度）
 *   Z 轴 = 北（布景纵深，投影后向屏幕上方退）
 *
 * 太阳方向向量 u（从场景指向太阳）使用 ENU 分量：
 *   u = (u_E, u_U, u_N) = (x, y, z)
 * 太阳方位角 az 为罗盘角（从正北顺时针）：az = atan2(u_E, u_N)
 * 太阳高度角 h：sin h = u_U
 * 光线（阴影投射方向）d = -u（平行光）。
 *
 * 本文件同时可在浏览器（window.SunGeo）与 Node（module.exports）中使用，
 * 便于用 tools/tune.mjs 对同一套几何代码做布局校验。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SunGeo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const norm3 = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  /* ---------------- 太阳天文模型 ----------------
   * latDeg : 纬度（北纬为正）
   * dayOfYear : 一年中的第几天（1..365），用近似赤纬公式
   * hour : 当地太阳时小时（12 = 太阳正南/正北过中天）
   * 返回高度角 h(度)、罗盘方位角 az(度, 0=北 顺时针)、单位方向 u。
   */
  function solarPosition(latDeg, dayOfYear, hour) {
    const lat = latDeg * DEG;
    // 赤纬近似（Cooper / NOAA 常用式）
    const decl = 23.44 * Math.sin(360 * (dayOfYear - 81) / 365 * DEG) * DEG;
    // 时角：正午 0，上午为负，下午为正
    const H = 15 * (hour - 12) * DEG;

    const sinH = Math.sin(lat) * Math.sin(decl) +
                 Math.cos(lat) * Math.cos(decl) * Math.cos(H);
    const h = Math.asin(clamp(sinH, -1, 1));

    // ENU 三分量（由球面三角直接导出，符号已校验）
    const uU = sinH;
    const uE = -Math.cos(decl) * Math.sin(H);
    const uN = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(H);
    const u = norm3([uE, uU, uN]);

    // 罗盘方位角：从正北(+Z)顺时针，atan2(东, 北)
    let az = Math.atan2(u[0], u[2]) * RAD;
    if (az < 0) az += 360;

    // 日出 / 日落（太阳中心高度 0；忽略大气折射与均时差）
    let sunrise = null, sunset = null, dayLength = 0;
    const cosH0 = -Math.tan(lat) * Math.tan(decl);
    if (cosH0 >= -1 && cosH0 <= 1) {
      const H0 = Math.acos(cosH0) * RAD;
      sunrise = 12 - H0 / 15;
      sunset = 12 + H0 / 15;
      dayLength = 2 * H0 / 15;
    } else if (cosH0 < -1) {
      sunrise = 0; sunset = 24; dayLength = 24; // 极昼
    } else {
      sunrise = null; sunset = null; // 极夜
    }

    return {
      hour, hDeg: h * RAD, azDeg: az,
      hRad: h,
      u: { x: u[0], y: u[1], z: u[2] }, // x=东 y=上 z=北
      sunrise, sunset, dayLength,
      declDeg: decl * RAD,
    };
  }

  const COMPASS = ['北', '北东北', '东北', '东东北', '东', '东东南', '东南', '南东南',
    '南', '南西南', '西南', '西西南', '西', '西西北', '西北', '北西北'];
  function compassLabel(azDeg) {
    const i = Math.round(((azDeg % 360) / 22.5)) % 16;
    return COMPASS[i];
  }
  function fmtClock(hours) {
    if (hours === null || hours === undefined || Number.isNaN(hours)) return '--:--';
    let h = Math.floor(hours);
    let m = Math.round((hours - h) * 60);
    if (m === 60) { m = 0; h += 1; }
    h = ((h % 24) + 24) % 24;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /* ---------------- 2D 多边形工具 ---------------- */
  // 凸包（输入 [[x,z]...]，返回凸包顶点，逆时针或顺时针均可）
  function convexHull(points) {
    const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (pts.length <= 2) return pts;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-10) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-10) upper.pop();
      upper.push(p);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }

  // 点在多边形内（射线法）
  function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  /* Sutherland–Hodgman：用轴对齐矩形 [x0,x1]×[y0,y1] 裁剪多边形 */
  function clipRect(poly, x0, y0, x1, y1) {
    if (!poly || poly.length < 3) return [];
    let out = poly.slice();
    const edges = [
      { inside: (p) => p[0] >= x0 - 1e-9, intersect: (a, b) => { const t = (x0 - a[0]) / (b[0] - a[0]); return [x0, lerp(a[1], b[1], t)]; } },
      { inside: (p) => p[0] <= x1 + 1e-9, intersect: (a, b) => { const t = (x1 - a[0]) / (b[0] - a[0]); return [x1, lerp(a[1], b[1], t)]; } },
      { inside: (p) => p[1] >= y0 - 1e-9, intersect: (a, b) => { const t = (y0 - a[1]) / (b[1] - a[1]); return [lerp(a[0], b[0], t), y0]; } },
      { inside: (p) => p[1] <= y1 + 1e-9, intersect: (a, b) => { const t = (y1 - a[1]) / (b[1] - a[1]); return [lerp(a[0], b[0], t), y1]; } },
    ];
    for (const e of edges) {
      if (!out.length) break;
      const input = out;
      out = [];
      let s = input[input.length - 1];
      for (const p of input) {
        if (e.inside(p)) {
          if (!e.inside(s)) out.push(e.intersect(s, p));
          out.push(p);
        } else if (e.inside(s)) {
          out.push(e.intersect(s, p));
        }
        s = p;
      }
    }
    // 去重相邻点
    const cleaned = [];
    for (const p of out) {
      const last = cleaned[cleaned.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) cleaned.push(p);
    }
    if (cleaned.length >= 3 &&
        Math.hypot(cleaned[0][0] - cleaned[cleaned.length - 1][0],
                   cleaned[0][1] - cleaned[cleaned.length - 1][1]) < 1e-6) cleaned.pop();
    return cleaned;
  }

  /* ---------------- 射线 vs 布景 ----------------
   * 射线 R(t) = P + t*dir（dir 为单位向量，t>=0 朝太阳方向）。
   * 返回最近命中的 t（>=0），未命中返回 null。
   */
  function rayBox(P, dir, box) {
    // box: {x0,x1,y0,y1,z0,z1}
    let tmin = -Infinity, tmax = Infinity;
    const axes = [['x', box.x0, box.x1], ['y', box.y0, box.y1], ['z', box.z0, box.z1]];
    for (const [ax, lo, hi] of axes) {
      const o = P[ax], d = dir[ax];
      if (Math.abs(d) < 1e-10) {
        if (o < lo - 1e-9 || o > hi + 1e-9) return null;
      } else {
        let t1 = (lo - o) / d, t2 = (hi - o) / d;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax + 1e-9) return null;
      }
    }
    if (tmax < -1e-9) return null;
    const t = tmin >= 0 ? tmin : tmax; // 原点在盒内时取穿出点
    return t >= -1e-9 ? Math.max(0, t) : null;
  }

  // 射线 vs 怪兽剪影（位于 z = mz 的竖直平面，由若干局部多边形组成）
  function rayMonster(P, dir, monster) {
    const mz = monster.z;
    if (Math.abs(dir.z) < 1e-10) return null;
    const t = (mz - P.z) / dir.z;
    if (t < -1e-9) return null;
    const qx = P.x + t * dir.x - monster.x;
    const qy = P.y + t * dir.y;
    for (const part of monster.parts) {
      if (pointInPolygon(qx, qy, part)) return Math.max(0, t);
    }
    return null;
  }

  // 对单个布景块做射线求交；piece.kind: 'building' | 'crane' | 'monster'
  function rayPiece(P, dir, piece, layout) {
    if (piece.kind === 'building') {
      const b = layout.buildings.find((bb) => bb.id === piece.id);
      return b ? rayBox(P, dir, b.box) : null;
    }
    if (piece.kind === 'monster') return rayMonster(P, dir, layout.monster);
    if (piece.kind === 'crane') {
      let best = null;
      for (const b of layout.crane.boxes) {
        const t = rayBox(P, dir, b);
        if (t !== null && (best === null || t < best)) best = t;
      }
      return best;
    }
    return null;
  }

  /* ---------------- 全天遮挡时段分析 ----------------
   * 对楼顶点 P，逐块布景扫描一整天，得到：
   *  1) 每块布景各自的遮挡时段（独立判断，逐块比较轮廓与太阳方向）
   *  2) 综合有效遮挡时段（取最近命中块）
   * 边界用二分 refine 到约 0.02 分钟。
   */
  function analyzeRoofPoint(P, layout, opts) {
    opts = opts || {};
    const lat = opts.latDeg != null ? opts.latDeg : layout.latDeg;
    const doy = opts.dayOfYear != null ? opts.dayOfYear : layout.dayOfYear;
    const step = opts.stepHours || 1 / 60; // 1 分钟
    const pieces = layout.pieces; // [{id,name,color,kind,...}]

    const times = [];
    for (let t = 0; t <= 24 + 1e-9; t += step) times.push(Math.min(24, t));

    const sunAt = (t) => solarPosition(lat, doy, t);
    const blockedFlags = pieces.map(() => new Array(times.length).fill(false));
    const firstBlocker = new Array(times.length).fill(null);
    const altCurve = [];

    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      const s = sunAt(t);
      altCurve.push({ t, h: s.hDeg, az: s.azDeg });
      if (s.hDeg <= 0.1) continue; // 地平线下无日照，不参与遮挡
      const dir = s.u;
      let bestT = Infinity, bestId = null;
      for (let k = 0; k < pieces.length; k++) {
        const piece = pieces[k];
        if (piece.id === opts.excludeId) continue; // 楼顶所在楼自身
        const hit = rayPiece(P, dir, piece, layout);
        if (hit !== null) {
          blockedFlags[k][i] = true;
          if (hit < bestT) { bestT = hit; bestId = piece.id; }
        }
      }
      firstBlocker[i] = bestId;
    }

    // 由布尔序列提取区间，并二分精修边界
    function runsToIntervals(flags, predicateAt) {
      const intervals = [];
      let i = 0;
      while (i < times.length) {
        if (!flags[i]) { i++; continue; }
        let j = i;
        while (j + 1 < times.length && flags[j + 1]) j++;
        let start = times[i], end = times[j];
        if (i > 0) {
          // 左边界：times[i-1] false -> times[i] true
          let lo = times[i - 1], hi = times[i];
          for (let it = 0; it < 16; it++) {
            const mid = (lo + hi) / 2;
            if (predicateAt(mid)) hi = mid; else lo = mid;
          }
          start = hi;
        }
        if (j < times.length - 1) {
          let lo = times[j], hi = times[j + 1];
          for (let it = 0; it < 16; it++) {
            const mid = (lo + hi) / 2;
            if (predicateAt(mid)) lo = mid; else hi = mid;
          }
          end = lo;
        }
        if (end - start > 0.005) intervals.push({ start, end });
        i = j + 1;
      }
      return intervals;
    }

    const perPiece = pieces.map((piece, k) => {
      const flags = blockedFlags[k];
      const predicateAt = (t) => {
        const s = sunAt(t);
        if (s.hDeg <= 0.1) return false;
        return rayPiece(P, s.u, piece, layout) !== null;
      };
      return { id: piece.id, name: piece.name, color: piece.color, kind: piece.kind,
               intervals: runsToIntervals(flags, predicateAt) };
    });

    // 综合（最近遮挡块）区间
    const effIntervals = [];
    let i = 0;
    while (i < times.length) {
      const id = firstBlocker[i];
      if (!id) { i++; continue; }
      let j = i;
      while (j + 1 < times.length && firstBlocker[j + 1] === id) j++;
      const piece = pieces.find((p) => p.id === id);
      effIntervals.push({ start: times[i], end: times[j], blockerId: id,
                          name: piece ? piece.name : id, color: piece ? piece.color : '#888' });
      i = j + 1;
    }
    // 综合区间边界也做一次精修（按“该块是否为最近命中”）
    for (const iv of effIntervals) {
      const piece = pieces.find((p) => p.id === iv.blockerId);
      const effPred = (t) => {
        const s = sunAt(t);
        if (s.hDeg <= 0.1) return null;
        let best = null, bestT = Infinity;
        for (const pc of pieces) {
          if (pc.id === opts.excludeId) continue;
          const hit = rayPiece(P, s.u, pc, layout);
          if (hit !== null && hit < bestT) { bestT = hit; best = pc.id; }
        }
        return best;
      };
      // 左边界精修
      if (iv.start > 0) {
        let lo = Math.max(0, iv.start - step * 2), hi = iv.start;
        for (let it = 0; it < 14; it++) {
          const mid = (lo + hi) / 2;
          if (effPred(mid) === iv.blockerId) hi = mid; else lo = mid;
        }
        iv.start = hi;
      }
      if (iv.end < 24) {
        let lo = iv.end, hi = Math.min(24, iv.end + step * 2);
        for (let it = 0; it < 14; it++) {
          const mid = (lo + hi) / 2;
          if (effPred(mid) === iv.blockerId) lo = mid; else hi = mid;
        }
        iv.end = lo;
      }
    }

    return { point: P, perPiece, effective: effIntervals, curve: altCurve,
             solar: { lat: lat, doy } };
  }

  /* ---------------- 区间合并（展示用） ----------------
   * 剪影由多个部件组成，太阳扫过时射线可能在角/头/肩刺之间短暂落空，
   * 形成相邻小区间；gapHours 内的间隙合并为一个观测时段。
   */
  function mergeIntervals(intervals, gapHours) {
    if (!intervals.length) return [];
    const sorted = intervals.slice().sort((a, b) => a.start - b.start);
    const out = [{ start: sorted[0].start, end: sorted[0].end }];
    for (let i = 1; i < sorted.length; i++) {
      const last = out[out.length - 1], cur = sorted[i];
      if (cur.start - last.end <= gapHours) last.end = Math.max(last.end, cur.end);
      else out.push({ start: cur.start, end: cur.end });
    }
    return out;
  }

  /* ---------------- 真实投影：阴影多边形 ----------------
   * 光线方向 d = -u。把caster多边形的每个顶点沿 d 投到接收平面，
   * 再用接收矩形裁剪 —— 这是平行光下的真实透视（仿射）投影，
   * 影子长度随高度 y 按 y*cot(h) 增长，而非整体等比缩放。
   */
  function projectVertexToPlane(p, d, plane) {
    // plane: {axis:'x'|'y'|'z', value:number}
    const coord = p[plane.axis];
    const dd = d[plane.axis];
    if (Math.abs(dd) < 1e-12) return null;
    const t = (plane.value - coord) / dd;
    if (t < -1e-7) return null; // 沿光线反方向
    return { x: p.x + t * d.x, y: p.y + t * d.y, z: p.z + t * d.z, t };
  }

  // 生成所有接收面（地面 + 每栋楼的 5 个面）
  function buildReceivers(layout) {
    const R = [];
    const g = layout.ground;
    R.push({ id: 'ground', name: '地面', axis: 'y', value: 0,
             rect: { a0: g.x0, a1: g.x1, b0: g.z0, b1: g.z1 },
             toLocal: (q) => [q.x, q.z], toWorld: (a, b) => ({ x: a, y: 0, z: b }),
             kind: 'ground' });
    for (const b of layout.buildings) {
      const bx = b.box;
      // 南立面 z = z0（朝向 -Z / 观察者一侧）
      R.push({ id: `${b.id}:z0`, buildingId: b.id, face: '南立面', axis: 'z', value: bx.z0,
               rect: { a0: bx.x0, a1: bx.x1, b0: 0, b1: bx.y1 },
               toLocal: (q) => [q.x, q.y], toWorld: (a, bv) => ({ x: a, y: bv, z: bx.z0 }),
               kind: 'face' });
      // 北立面 z = z1
      R.push({ id: `${b.id}:z1`, buildingId: b.id, face: '北立面', axis: 'z', value: bx.z1,
               rect: { a0: bx.x0, a1: bx.x1, b0: 0, b1: bx.y1 },
               toLocal: (q) => [q.x, q.y], toWorld: (a, bv) => ({ x: a, y: bv, z: bx.z1 }),
               kind: 'face' });
      // 东立面 x = x1
      R.push({ id: `${b.id}:x1`, buildingId: b.id, face: '东立面', axis: 'x', value: bx.x1,
               rect: { a0: bx.z0, a1: bx.z1, b0: 0, b1: bx.y1 },
               toLocal: (q) => [q.z, q.y], toWorld: (a, bv) => ({ x: bx.x1, y: bv, z: a }),
               kind: 'face' });
      // 西立面 x = x0
      R.push({ id: `${b.id}:x0`, buildingId: b.id, face: '西立面', axis: 'x', value: bx.x0,
               rect: { a0: bx.z0, a1: bx.z1, b0: 0, b1: bx.y1 },
               toLocal: (q) => [q.z, q.y], toWorld: (a, bv) => ({ x: bx.x0, y: bv, z: a }),
               kind: 'face' });
      // 屋顶 y = y1
      R.push({ id: `${b.id}:roof`, buildingId: b.id, face: '屋顶', axis: 'y', value: bx.y1,
               rect: { a0: bx.x0, a1: bx.x1, b0: bx.z0, b1: bx.z1 },
               toLocal: (q) => [q.x, q.z], toWorld: (a, bv) => ({ x: a, y: bx.y1, z: bv }),
               kind: 'roof' });
    }
    return R;
  }

  // 把一个 3D 多边形（顶点为 {x,y,z} 数组）沿光投到 receiver，裁剪后返回 3D 多边形数组
  function projectPolyToReceiver(poly3, d, rec) {
    const proj = [];
    for (const p of poly3) {
      const q = projectVertexToPlane(p, d, { axis: rec.axis, value: rec.value });
      if (!q) return [];
      proj.push(q);
    }
    const local = proj.map((q) => rec.toLocal(q));
    const clipped = clipRect(local, rec.rect.a0, rec.rect.b0, rec.rect.a1, rec.rect.b1);
    if (clipped.length < 3) return [];
    return [clipped.map(([a, bv]) => rec.toWorld(a, bv))];
  }

  // 盒体在地面上的真实阴影 = 8 顶点投影到 y=0 的凸包（矩形与其沿光平移体的凸包）
  function boxGroundShadow(box, sun) {
    const d = { x: -sun.u.x, y: -sun.u.y, z: -sun.u.z };
    const corners = [];
    for (const x of [box.x0, box.x1])
      for (const y of [box.y0, box.y1])
        for (const z of [box.z0, box.z1]) {
          const t = y / sun.u.y; // 到 y=0
          if (t < 0) continue;
          corners.push([x + t * d.x, z + t * d.z]);
        }
    return convexHull(corners);
  }

  // 怪兽最高点（角尖）的地面影端点与影长读数
  function monsterShadowReadout(layout, sun) {
    const m = layout.monster;
    let topY = 0, topX = m.x, topZ = m.z;
    for (const part of m.parts) for (const [lx, y] of part) {
      if (y > topY) { topY = y; topX = m.x + lx; topZ = m.z; }
    }
    const len = topY / Math.tan(sun.hRad); // H * cot(h)
    const d = { x: -sun.u.x, y: -sun.u.y, z: -sun.u.z };
    const t = topY / sun.u.y;
    const end = { x: topX + t * d.x, y: 0, z: topZ + t * d.z };
    const feet = { x: m.x, y: 0, z: m.z };
    return { length: len, topY, feet, end,
             multiplier: topY > 0 ? len / topY : 0 };
  }

  // 计算整场景阴影绘制数据（世界坐标）
  function computeShadowWorld(layout, sun) {
    const d = { x: -sun.u.x, y: -sun.u.y, z: -sun.u.z };
    const out = { groundPolys: [], decals: [] };

    if (sun.hDeg > 0.2) {
      // 1) 所有盒状布景（楼、塔吊各段）的地面阴影凸包
      const boxes = [];
      for (const b of layout.buildings) boxes.push(b.box);
      boxes.push(...layout.crane.boxes);
      for (const bx of boxes) {
        const hull = boxGroundShadow(bx, sun);
        const g = layout.ground;
        const clipped = clipRect(hull, g.x0, g.z0, g.x1, g.z1);
        if (clipped.length >= 3) out.groundPolys.push(clipped.map(([x, z]) => ({ x, y: 0.02, z })));
      }

      // 2) 怪兽剪影各部件投影到所有接收面
      const receivers = buildReceivers(layout);
      const m = layout.monster;
      const monsterPolys3 = m.parts.map((part) =>
        part.map(([lx, y]) => ({ x: m.x + lx, y, z: m.z })));
      for (const rec of receivers) {
        const polys = [];
        for (const mp of monsterPolys3) {
          const pp = projectPolyToReceiver(mp, d, rec);
          for (const p of pp) polys.push(p);
        }
        if (polys.length) out.decals.push({ receiverId: rec.id, buildingId: rec.buildingId || null,
                                             face: rec.face || '地面', kind: rec.kind, polys });
      }
      // ground receiver 的怪兽投影并入 groundPolys
      const groundDecal = out.decals.find((dc) => dc.receiverId === 'ground');
      if (groundDecal) {
        for (const p of groundDecal.polys) out.groundPolys.push(p.map((q) => ({ ...q, y: 0.03 })));
        out.decals = out.decals.filter((dc) => dc.receiverId !== 'ground');
      }
    }
    return out;
  }

  /* ---------------- 斜投影相机 ----------------
   * 屏幕： sx = CX + K*(x + OX*z)
   *         sy = CY - K*y - OY*z
   * OX/OY 为纵深轴的斜投影系数（纵深向右上方退）。
   */
  const DEFAULT_CAM = { OX: 0.30, OY: 0.52 };

  function fitCamera(layout, W, H, opts) {
    opts = opts || {};
    const OX = opts.OX != null ? opts.OX : DEFAULT_CAM.OX;
    const OY = opts.OY != null ? opts.OY : DEFAULT_CAM.OY;
    // 用场景静态包络（地面四角 + 最高构件顶点）求 K 与中心
    const env = [];
    const g = layout.ground;
    for (const x of [g.x0, g.x1]) for (const z of [g.z0, g.z1]) env.push([x + OX * z, -OY * z]);
    for (const b of layout.buildings) {
      const bx = b.box;
      for (const x of [bx.x0, bx.x1]) for (const z of [bx.z0, bx.z1]) {
        env.push([x + OX * z, -bx.y1 - OY * z]);
      }
    }
    const cr = layout.crane;
    for (const bx of cr.boxes) {
      for (const x of [bx.x0, bx.x1]) for (const y of [bx.y0, bx.y1]) for (const z of [bx.z0, bx.z1])
        env.push([x + OX * z, -y - OY * z]);
    }
    const m = layout.monster;
    for (const part of m.parts) for (const [lx, y] of part)
      env.push([m.x + lx + OX * m.z, -y - OY * m.z]);

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [sx, sy] of env) {
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    const padX = opts.padX != null ? opts.padX : 26;
    const padY = opts.padY != null ? opts.padY : 24;
    const K = Math.min((W - padX * 2) / (maxX - minX), (H - padY * 2) / (maxY - minY));
    const CX = W / 2 - K * (minX + maxX) / 2;
    const CY = H / 2 - K * (minY + maxY) / 2 + (opts.centerBiasY || 0);
    return { K, CX, CY, OX, OY, W, H };
  }

  function project(cam, p) {
    return [cam.CX + cam.K * (p.x + cam.OX * p.z),
            cam.CY - cam.K * p.y - cam.OY * cam.K * p.z];
  }
  function unprojectRoof(cam, sx, sy, yRoof) {
    // 已知点在 y = yRoof 平面上，由屏幕坐标反解世界 (x,z)
    const z = (cam.CY - sy - cam.K * yRoof) / (cam.OY * cam.K);
    const x = (sx - cam.CX) / cam.K - cam.OX * z;
    return { x, y: yRoof, z };
  }

  return {
    DEG, RAD, clamp, lerp,
    solarPosition, compassLabel, fmtClock,
    convexHull, pointInPolygon, clipRect, mergeIntervals,
    rayBox, rayMonster, rayPiece, analyzeRoofPoint,
    buildReceivers, projectPolyToReceiver, boxGroundShadow,
    monsterShadowReadout, computeShadowWorld,
    fitCamera, project, unprojectRoof,
  };
});
