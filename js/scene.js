/*
 * scene.js — 用 Fabric.js 把几何层结果渲染为特摄微缩布景
 * 暴露 window.StageScene.renderScene(fc, LAYOUT, state) -> cam
 * state: { time: 小时, selected: {buildingId, point:{x,y,z}} | null,
 *          highlightId: string | null }
 */
(function () {
  'use strict';
  const G = window.SunGeo;
  const F = window.fabric;

  /* 确定性伪随机（窗户亮灯等） */
  function hash01(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
  }

  /* #rrggbb + alpha -> rgba() 字符串（用于图表联动高亮） */
  function hexA(hex, a) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function toScreen(cam, p) {
    const q = G.project(cam, p);
    return { x: q[0], y: q[1] };
  }
  function polyPath(points2) {
    return points2.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') + ' Z';
  }
  function makePath(subs2, opts) {
    const data = subs2.map(polyPath).join(' ');
    return new F.Path(data, Object.assign({
      selectable: false, evented: false, objectCaching: false,
      stroke: null, strokeWidth: 0,
    }, opts));
  }
  function makePoly(points2, opts) {
    return new F.Polygon(points2, Object.assign({
      selectable: false, evented: false,
    }, opts));
  }
  // Fabric 5 的 Line 构造要求首参为 [x1,y1,x2,y2] 数组；辅助函数保留四参数写法
  function line(x1, y1, x2, y2, opts) {
    return new F.Line([x1, y1, x2, y2], Object.assign({
      selectable: false, evented: false,
    }, opts));
  }

  /* 线段对矩形（XZ 平面）裁剪，Liang–Barsky */
  function clipSegXZ(x0, z0, x1, z1, rx0, rz0, rx1, rz1) {
    const dx = x1 - x0, dz = z1 - z0;
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dz, dz];
    const q = [x0 - rx0, rx1 - x0, z0 - rz0, rz1 - z0];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-12) { if (q[i] < 0) return null; }
      else {
        const t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
        else { if (t < t0) return null; if (t < t1) t1 = t; }
      }
    }
    return [
      { x: x0 + t0 * dx, z: z0 + t0 * dz },
      { x: x0 + t1 * dx, z: z0 + t1 * dz },
    ];
  }

  const MAT = {
    ground: '#48506a',
    fascia: '#2c3350',
    front: '#26304f',
    side: '#1a2138',
    roof: '#35416b',
    eq: '#222c4c',
    craneFront: '#232d4e',
    craneSide: '#151c33',
    craneRoof: '#2b3760',
    monster: '#0d1326',
    shadowGround: 'rgba(9, 13, 29, 0.34)',
    shadowWall: 'rgba(8, 12, 27, 0.40)',
    ray: '#ffb347',
    amber: '#ffd166',
  };

  /* 盒体三个可见面（南 z0 / 东 x1 / 顶 y1）的世界坐标四边形。
   * 注意底边上的 y 必须用 box.y0（塔吊臂段悬空，y0>0），不能硬编码 0。 */
  function visibleFaces(box) {
    return {
      south: [
        { x: box.x0, y: box.y0, z: box.z0 }, { x: box.x1, y: box.y0, z: box.z0 },
        { x: box.x1, y: box.y1, z: box.z0 }, { x: box.x0, y: box.y1, z: box.z0 },
      ],
      east: [
        { x: box.x1, y: box.y0, z: box.z0 }, { x: box.x1, y: box.y0, z: box.z1 },
        { x: box.x1, y: box.y1, z: box.z1 }, { x: box.x1, y: box.y1, z: box.z0 },
      ],
      roof: [
        { x: box.x0, y: box.y1, z: box.z0 }, { x: box.x1, y: box.y1, z: box.z0 },
        { x: box.x1, y: box.y1, z: box.z1 }, { x: box.x0, y: box.y1, z: box.z1 },
      ],
    };
  }
  const zMean = (pts) => pts.reduce((s, p) => s + p.z, 0) / pts.length;

  /* 窗户子路径（屏幕坐标），分普通/亮灯两组 */
  function windowSubs(cam, b, face) {
    const normal = [], lit = [];
    const isSouth = face === 'south';
    const a0 = isSouth ? b.x0 : b.z0;
    const a1 = isSouth ? b.x1 : b.z1;
    const width = a1 - a0;
    const cols = Math.max(2, Math.round(width / 2.3));
    const rows = b.floors || Math.max(2, Math.round(b.h / 3));
    const cellW = (width * 0.78) / cols;
    const winW = cellW * 0.56;
    const floorH = (b.h - 1.6) / rows;
    const winH = Math.min(1.45, floorH * 0.52);
    for (let r = 0; r < rows; r++) {
      const y = 1.5 + r * floorH;
      if (y + winH > b.h - 0.5) continue;
      for (let c = 0; c < cols; c++) {
        const a = a0 + width * 0.11 + c * ((width * 0.78) / cols) + (cellW - winW) / 2;
        const local = [[a, y], [a + winW, y], [a + winW, y + winH], [a, y + winH]];
        const world = local.map(([aa, yy]) => isSouth
          ? { x: aa, y: yy, z: b.z0 }
          : { x: b.x1, y: yy, z: aa });
        const screen = world.map((p) => toScreen(cam, p));
        const key = `${b.id}-${face}-${r}-${c}`;
        (hash01(key) < 0.22 ? lit : normal).push(screen);
      }
    }
    return { normal, lit };
  }

  function renderScene(fc, L, state) {
    state = state || {};
    const W = fc.getWidth() || 800;
    const H = fc.getHeight() || 500;
    const cam = G.fitCamera(L, W, H, { padX: 16, padY: 14 });
    const sun = G.solarPosition(L.latDeg, L.dayOfYear, state.time);
    const daylight = sun.hDeg > 0.2;
    const shadows = daylight ? G.computeShadowWorld(L, sun) : { groundPolys: [], decals: [] };

    fc.clear();
    const queue = []; // {z, seq, obj}
    const add = (z, seq, obj) => queue.push({ z, seq, obj });

    /* ---- 地面基座 + 前沿厚度 ---- */
    const g = L.ground;
    const groundQuad = [
      { x: g.x0, y: 0, z: g.z0 }, { x: g.x1, y: 0, z: g.z0 },
      { x: g.x1, y: 0, z: g.z1 }, { x: g.x0, y: 0, z: g.z1 },
    ];
    add(1e12, 0, makePoly(groundQuad.map((p) => toScreen(cam, p)), { fill: MAT.ground }));
    const fascia = [
      { x: g.x0, y: -2.2, z: g.z0 }, { x: g.x1, y: -2.2, z: g.z0 },
      { x: g.x1, y: 0, z: g.z0 }, { x: g.x0, y: 0, z: g.z0 },
    ];
    add(1e11, 0, makePoly(fascia.map((p) => toScreen(cam, p)), { fill: MAT.fascia }));

    /* ---- 地面网格（微缩布景比例尺感） ---- */
    const gridSubs = [];
    for (let z = g.z0; z <= g.z1 + 0.01; z += 4) {
      gridSubs.push([toScreen(cam, { x: g.x0, y: 0.01, z }), toScreen(cam, { x: g.x1, y: 0.01, z })]);
    }
    for (let x = Math.ceil(g.x0 / 8) * 8; x <= g.x1; x += 8) {
      gridSubs.push([toScreen(cam, { x, y: 0.01, z: g.z0 }), toScreen(cam, { x, y: 0.01, z: g.z1 })]);
    }
    add(1e10, 0, makePath(gridSubs, { fill: null, stroke: 'rgba(196,210,248,0.075)', strokeWidth: 1 }));

    /* ---- 地面阴影（所有盒体凸包 + 怪兽投影，合并为单个 Path，避免叠加发暗） ---- */
    if (shadows.groundPolys.length) {
      const subs = shadows.groundPolys.map((poly) => poly.map((p) => toScreen(cam, p)));
      add(9e9, 0, makePath(subs, { fill: MAT.shadowGround }));
    }

    /* ---- 楼群 ---- */
    const decalByBuilding = {};
    for (const dc of shadows.decals) {
      if (!dc.buildingId) continue;
      (decalByBuilding[dc.buildingId] = decalByBuilding[dc.buildingId] || []).push(dc);
    }

    for (const b of L.buildings) {
      const faces = visibleFaces(b.box);
      const isSelected = state.selected && state.selected.buildingId === b.id;
      const isHighlight = state.highlightId === b.id;

      // 三个可见面
      const southObj = makePoly(faces.south.map((p) => toScreen(cam, p)),
        { fill: isHighlight ? hexA(b.color, 0.22) : MAT.front });
      add(zMean(faces.south), 10, southObj);
      const eastObj = makePoly(faces.east.map((p) => toScreen(cam, p)),
        { fill: isHighlight ? hexA(b.color, 0.14) : MAT.side });
      add(zMean(faces.east), 10, eastObj);

      // 屋顶（可点击）
      const roofPts = faces.roof.map((p) => toScreen(cam, p));
      const roofObj = makePoly(roofPts, {
        fill: isSelected ? 'rgba(255,209,102,0.22)' : MAT.roof,
        stroke: isSelected ? MAT.amber : 'rgba(8,12,26,0.55)',
        strokeWidth: isSelected ? 2.5 : 1,
        evented: true, selectable: false, hoverCursor: 'pointer',
      });
      roofObj.roofMeta = { buildingId: b.id };
      add(zMean(faces.roof), 12, roofObj);

      // 屋顶设备小屋
      if (b.h >= 11) {
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        const ew = Math.min(2.6, (b.x1 - b.x0) * 0.3), ed = Math.min(2.0, (b.z1 - b.z0) * 0.3);
        const eq = [
          { x: cx - ew / 2, y: b.h + 0.05, z: cz - ed / 2 }, { x: cx + ew / 2, y: b.h + 0.05, z: cz - ed / 2 },
          { x: cx + ew / 2, y: b.h + 0.05, z: cz + ed / 2 }, { x: cx - ew / 2, y: b.h + 0.05, z: cz + ed / 2 },
        ];
        add(zMean(eq), 13, makePoly(eq.map((p) => toScreen(cam, p)), { fill: MAT.eq, stroke: 'rgba(0,0,0,.35)', strokeWidth: 1 }));
        if (b.h >= 19) {
          const ant = [toScreen(cam, { x: cx, y: b.h + 0.1, z: cz }), toScreen(cam, { x: cx, y: b.h + 3.2, z: cz })];
          add(zMean(eq), 14, line(ant[0].x, ant[0].y, ant[1].x, ant[1].y,
            { stroke: '#0c1122', strokeWidth: 2, selectable: false, evented: false }));
        }
      }

      // 窗户
      for (const faceName of ['south', 'east']) {
        const w = windowSubs(cam, b, faceName);
        const zc = faceName === 'south' ? b.z0 : (b.z0 + b.z1) / 2;
        if (w.normal.length) add(zc, 20, makePath(w.normal, { fill: 'rgba(158,184,235,0.12)' }));
        if (w.lit.length) add(zc, 21, makePath(w.lit, { fill: 'rgba(255,196,120,0.30)' }));
      }

      // 怪兽阴影落在该楼可见面上的贴花
      for (const dc of (decalByBuilding[b.id] || [])) {
        if (!dc.receiverId.endsWith(':z0') && !dc.receiverId.endsWith(':x1') && !dc.receiverId.endsWith(':roof')) continue;
        const subs = dc.polys.map((poly) => poly.map((p) => toScreen(cam, p)));
        const zKey = dc.receiverId.endsWith(':z0') ? b.z0 : (dc.receiverId.endsWith(':x1') ? (b.z0 + b.z1) / 2 : (b.z0 + b.z1) / 2);
        add(zKey, 30, makePath(subs, { fill: MAT.shadowWall }));
      }

      // 图表联动高亮描边
      if (isHighlight) {
        for (const f of [faces.south, faces.east, faces.roof]) {
          add(zMean(f), 31, makePoly(f.map((p) => toScreen(cam, p)), {
            fill: null, stroke: b.color, strokeWidth: 2.2,
          }));
        }
      }
    }

    /* ---- 塔吊（盒段剪影 + 桁架线 + 缆钩） ---- */
    const cr = L.crane;
    for (const box of cr.boxes) {
      const faces = visibleFaces(box);
      add(zMean(faces.south), 10, makePoly(faces.south.map((p) => toScreen(cam, p)), { fill: MAT.craneFront }));
      add(zMean(faces.east), 10, makePoly(faces.east.map((p) => toScreen(cam, p)), { fill: MAT.craneSide }));
      add(zMean(faces.roof), 12, makePoly(faces.roof.map((p) => toScreen(cam, p)), { fill: MAT.craneRoof }));
    }
    const d = cr.draw;
    // 塔身桁架斜撑
    const mastBase = toScreen(cam, { x: d.mastX - 0.4, y: 0, z: d.mastZ });
    const mastTop = toScreen(cam, { x: d.mastX - 0.4, y: d.mastH, z: d.mastZ });
    add(d.mastZ, 15, line(mastBase.x, mastBase.y, mastTop.x, mastTop.y,
      { stroke: '#0c1122', strokeWidth: Math.max(2.5, cam.K * 0.55), selectable: false, evented: false }));
    const mastBase2 = toScreen(cam, { x: d.mastX + 0.4, y: 0, z: d.mastZ });
    const mastTop2 = toScreen(cam, { x: d.mastX + 0.4, y: d.mastH, z: d.mastZ });
    add(d.mastZ, 15, line(mastBase2.x, mastBase2.y, mastTop2.x, mastTop2.y,
      { stroke: '#0c1122', strokeWidth: Math.max(2.5, cam.K * 0.55), selectable: false, evented: false }));
    for (let y = 2; y < d.mastH; y += 3) {
      const a = toScreen(cam, { x: d.mastX - 0.4, y, z: d.mastZ });
      const bq = toScreen(cam, { x: d.mastX + 0.4, y: y + 2.2, z: d.mastZ });
      add(d.mastZ, 16, line(a.x, a.y, bq.x, bq.y, { stroke: 'rgba(10,15,30,.85)', strokeWidth: 1.2, selectable: false, evented: false }));
    }
    // 起重臂桁架（上下弦 + 斜腹杆）
    const jL = toScreen(cam, { x: d.jibLeftX, y: d.jibY + 0.35, z: d.jibZ });
    const jR = toScreen(cam, { x: d.jibRightX, y: d.jibY + 0.35, z: d.jibZ });
    add(d.jibZ, 15, line(jL.x, jL.y, jR.x, jR.y, { stroke: '#0c1122', strokeWidth: Math.max(3, cam.K * 0.7), selectable: false, evented: false }));
    const jL2 = toScreen(cam, { x: d.jibLeftX, y: d.jibY - 0.45, z: d.jibZ });
    const jR2 = toScreen(cam, { x: d.jibRightX, y: d.jibY - 0.45, z: d.jibZ });
    add(d.jibZ, 15, line(jL2.x, jL2.y, jR2.x, jR2.y, { stroke: '#0c1122', strokeWidth: Math.max(2, cam.K * 0.4), selectable: false, evented: false }));
    for (let x = d.jibLeftX; x < d.jibRightX - 1; x += 2.6) {
      const a = toScreen(cam, { x, y: d.jibY - 0.45, z: d.jibZ });
      const bq = toScreen(cam, { x: x + 1.3, y: d.jibY + 0.35, z: d.jibZ });
      add(d.jibZ, 16, line(a.x, a.y, bq.x, bq.y, { stroke: 'rgba(10,15,30,.8)', strokeWidth: 1.1, selectable: false, evented: false }));
    }
    // 吊钩缆 + 钩
    const cableTop = toScreen(cam, { x: d.hookX, y: d.jibY - 0.4, z: d.hookZ });
    const cableBot = toScreen(cam, { x: d.hookX, y: d.hookY + 0.6, z: d.hookZ });
    add(d.hookZ, 17, line(cableTop.x, cableTop.y, cableBot.x, cableBot.y,
      { stroke: '#0a0f20', strokeWidth: 1.6, selectable: false, evented: false }));
    const hookPts = [
      toScreen(cam, { x: d.hookX - 0.45, y: d.hookY + 0.7, z: d.hookZ }),
      toScreen(cam, { x: d.hookX + 0.45, y: d.hookY + 0.7, z: d.hookZ }),
      toScreen(cam, { x: d.hookX + 0.25, y: d.hookY - 0.2, z: d.hookZ }),
      toScreen(cam, { x: d.hookX - 0.25, y: d.hookY - 0.2, z: d.hookZ }),
    ];
    add(d.hookZ, 17, makePoly(hookPts, { fill: '#0a0f20' }));
    if (state.highlightId === 'crane') {
      for (const box of cr.boxes.slice(0, 3)) {
        const f = visibleFaces(box).south;
        add(zMean(f), 31, makePoly(f.map((p) => toScreen(cam, p)), { fill: null, stroke: cr.color, strokeWidth: 2.2 }));
      }
    }

    /* ---- 怪兽皮套剪影（所有部件合并为单个 Path） ---- */
    const m = L.monster;
    const monsterSubs = m.parts.map((part) =>
      part.map(([lx, y]) => toScreen(cam, { x: m.x + lx, y, z: m.z })));
    const monsterPath = makePath(monsterSubs, {
      fill: MAT.monster,
      stroke: state.highlightId === 'monster' ? m.color : 'rgba(130,160,235,0.28)',
      strokeWidth: state.highlightId === 'monster' ? 2.6 : 1,
    });
    add(m.z, 40, monsterPath);

    /* ---- 按画家算法排序入画布（远 z 先画，同深度按 seq） ---- */
    queue.sort((a, b) => (b.z - a.z) || (a.seq - b.seq));
    for (const it of queue) fc.add(it.obj);

    /* ---- 顶层叠加：选中点 / 影长标注 / 太阳射线 ---- */
    const overlays = [];

    // 选中楼顶观察点标记
    if (state.selected && state.selected.point) {
      const P = state.selected.point;
      const ps = toScreen(cam, P);
      overlays.push(new F.Circle({
        left: ps.x - 5.5, top: ps.y - 5.5, radius: 5.5,
        fill: MAT.amber, stroke: '#14102a', strokeWidth: 2,
        selectable: false, evented: false,
      }));
      overlays.push(new F.Circle({
        left: ps.x - 11, top: ps.y - 11, radius: 11,
        fill: 'rgba(255,209,102,0.18)', selectable: false, evented: false,
      }));

      if (daylight) {
        // 太阳方向射线（从楼顶观察点朝太阳）
        const R = 26;
        const end3 = { x: P.x + sun.u.x * R, y: P.y + sun.u.y * R, z: P.z + sun.u.z * R };
        const a = toScreen(cam, P), bq = toScreen(cam, end3);
        overlays.push(line(a.x, a.y, bq.x, bq.y, {
          stroke: MAT.ray, strokeWidth: 1.8, strokeDashArray: [5, 6], opacity: 0.9,
          selectable: false, evented: false,
        }));
        // 箭头
        const ang = Math.atan2(bq.y - a.y, bq.x - a.x);
        const ah = 11;
        const tip = { x: bq.x, y: bq.y };
        const p1 = { x: bq.x - ah * Math.cos(ang - 0.42), y: bq.y - ah * Math.sin(ang - 0.42) };
        const p2 = { x: bq.x - ah * Math.cos(ang + 0.42), y: bq.y - ah * Math.sin(ang + 0.42) };
        overlays.push(makePoly([tip, p1, p2], { fill: MAT.ray }));
        // 太阳标记（在画布内才画圆盘）
        if (bq.x > 24 && bq.x < W - 24 && bq.y > 24 && bq.y < H - 24) {
          overlays.push(new F.Circle({ left: bq.x - 26, top: bq.y - 26, radius: 26, fill: 'rgba(255,200,90,0.16)', selectable: false, evented: false }));
          overlays.push(new F.Circle({ left: bq.x - 11, top: bq.y - 11, radius: 11, fill: '#ffd43b', stroke: '#fff3d6', strokeWidth: 2, selectable: false, evented: false }));
        }
      }
    }

    // 怪兽影长尺寸线（沿地面阴影方向，裁剪到舞台范围；读数以 HUD 为准）
    if (daylight) {
      const ro = G.monsterShadowReadout(L, sun);
      const clip = clipSegXZ(ro.feet.x, ro.feet.z, ro.end.x, ro.end.z, g.x0, g.z0, g.x1, g.z1);
      if (clip && Math.hypot(clip[1].x - clip[0].x, clip[1].z - clip[0].z) > 1) {
        const a = toScreen(cam, { x: clip[0].x, y: 0.08, z: clip[0].z });
        const bq = toScreen(cam, { x: clip[1].x, y: 0.08, z: clip[1].z });
        overlays.push(line(a.x, a.y, bq.x, bq.y, {
          stroke: MAT.amber, strokeWidth: 2, strokeDashArray: [7, 5], opacity: 0.95,
          selectable: false, evented: false,
        }));
        const ang = Math.atan2(bq.y - a.y, bq.x - a.x);
        const ah = 12;
        overlays.push(makePoly([
          bq,
          { x: bq.x - ah * Math.cos(ang - 0.45), y: bq.y - ah * Math.sin(ang - 0.45) },
          { x: bq.x - ah * Math.cos(ang + 0.45), y: bq.y - ah * Math.sin(ang + 0.45) },
        ], { fill: MAT.amber }));
        const mid = { x: (a.x + bq.x) / 2, y: (a.y + bq.y) / 2 };
        const label = new F.Text(`影长 L=${ro.length.toFixed(1)}`, {
          left: mid.x, top: mid.y - 16, originX: 'center', originY: 'bottom',
          fontSize: 14, fontWeight: '700', fontFamily: 'Consolas, monospace',
          fill: MAT.amber, backgroundColor: 'rgba(9,13,29,0.78)', padding: 5,
          selectable: false, evented: false,
        });
        overlays.push(label);
      }
    }

    for (const o of overlays) fc.add(o);
    fc.requestRenderAll();
    return cam;
  }

  window.StageScene = { renderScene };
})();
