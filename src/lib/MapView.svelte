<script>
  import { onMount, onDestroy } from 'svelte';
  import * as PIXI from 'pixi.js';
  import { Viewport } from 'pixi-viewport';
  import { network, thresholds, selectedId, viewMode, focusReq, mapCmd, busy } from './stores.js';
  import { CLASS_DEFS, classifyFactory, HIGHLIGHT, DOWNSTREAM, DANGER } from './colors.js';
  import { buildClassGraphics, buildRasterSprite } from './render.js';
  import { exportMapImage } from './exportImage.js';

  let el;

  let app, viewport;
  let rasterSprite, netLayer, dangerLayer, hlLayer, arrowLayer, labelLayer;
  let fitScale = 1;
  let thresholdsVal = network.defaultThresholds.slice();
  let selId = null;
  let mode = 'basin';
  let labelPool = [];
  let arrows = [];
  let arrowPath = null; // {cum:[], pts:[]}
  let arrowOffset = 0;
  let rebuildTimer = null;
  let labelDirty = true;
  const unsubs = [];

  function classify() { return classifyFactory(thresholdsVal); }

  // ---------- 河网重着色 ----------
  function scheduleRebuild() {
    busy.set(true);
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildNetwork, 180);
  }

  function rebuildNetwork() {
    const cls = classify();
    if (netLayer) { viewport.removeChild(netLayer); netLayer.destroy({ children: true }); }
    netLayer = buildClassGraphics(network.segs, cls);
    viewport.addChild(netLayer);
    applyMode();
    rebuildLabels();
    rebuildHighlight();
    busy.set(false);
  }

  // ---------- 标注（屏幕空间，缩放旋转不堆叠） ----------
  function rebuildLabels() {
    if (labelLayer) { labelLayer.destroy({ children: true }); }
    labelLayer = new PIXI.Container();
    labelLayer.zIndex = 10;
    app.stage.addChild(labelLayer);
    labelPool = [];
    const cls = classify();
    for (const run of network.runs) {
      const rc = cls(run.maxAcc);
      if (rc < 2) continue; // 只标注二级支流及以上
      const size = rc >= 4 ? 16 : rc >= 3 ? 13 : 11;
      const t = new PIXI.Text(run.name, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: size,
        fontWeight: rc >= 4 ? 'bold' : 'normal',
        fill: 0x14324f,
        stroke: 0xffffff,
        strokeThickness: 3
      });
      t.anchor.set(0.5);
      t.visible = false;
      labelLayer.addChild(t);
      labelPool.push({ t, run, rc });
    }
    labelPool.sort((a, b) => b.rc - a.rc);
    labelDirty = true;
  }

  function updateLabels() {
    if (!labelLayer || !labelDirty) return;
    labelDirty = false;
    const fs = viewport.scale.x / fitScale; // 相对全图倍率
    const t4 = thresholdsVal[3];
    const placed = [];
    const W = el.clientWidth, H = el.clientHeight;
    for (const L of labelPool) {
      // 分级显示：全图只看主要干流，放大后逐级展开
      const show = L.run.maxAcc >= t4 * 6
        || (L.run.maxAcc >= t4 && fs > 2.5)
        || (L.rc === 3 && fs > 5)
        || (L.rc === 2 && fs > 9);
      if (!show) { L.t.visible = false; continue; }
      const p = viewport.toScreen(L.run.anchor.x, L.run.anchor.y);
      if (p.x < -60 || p.y < -30 || p.x > W + 60 || p.y > H + 30) { L.t.visible = false; continue; }
      const w = L.t.width, h = L.t.height;
      const box = { x: p.x - w / 2, y: p.y - h / 2, w, h };
      let hit = false;
      for (const o of placed) {
        if (box.x < o.x + o.w && box.x + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y) { hit = true; break; }
      }
      if (hit) { L.t.visible = false; continue; }
      placed.push(box);
      L.t.position.set(p.x, p.y);
      L.t.visible = true;
    }
  }

  // ---------- 选中高亮 + 流向箭头 ----------
  function downstreamPath(id) {
    const path = [];
    let cur = id;
    while (cur !== -1 && cur != null) { path.push(cur); cur = network.segs[cur].down; }
    return path;
  }

  function rebuildHighlight() {
    hlLayer.removeChildren().forEach(c => c.destroy());
    arrowLayer.removeChildren().forEach(c => c.destroy());
    arrows = [];
    arrowPath = null;
    if (selId == null) return;
    const cls = classify();
    const path = downstreamPath(selId);

    // 下游汇入路径（能看出它汇入哪条干流）
    const gDown = new PIXI.Graphics();
    gDown.lineStyle({ width: 460, color: DOWNSTREAM, alpha: 0.55, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
    for (let i = 1; i < path.length; i++) {
      const p = network.segs[path[i]].pts;
      gDown.moveTo(p[0].x, p[0].y);
      for (let j = 1; j < p.length; j++) gDown.lineTo(p[j].x, p[j].y);
    }
    hlLayer.addChild(gDown);

    // 选中河段：醒目色
    const gSel = new PIXI.Graphics();
    gSel.lineStyle({ width: 820, color: HIGHLIGHT, alpha: 0.95, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
    const sp = network.segs[selId].pts;
    gSel.moveTo(sp[0].x, sp[0].y);
    for (let j = 1; j < sp.length; j++) gSel.lineTo(sp[j].x, sp[j].y);
    hlLayer.addChild(gSel);

    // 汇流点标记：路径上第一条干流河段的入口
    for (let i = 1; i < path.length; i++) {
      const s = network.segs[path[i]];
      if (cls(s.acc) === 4) {
        const up = network.segs[path[i - 1]];
        const jp = up.pts[0];
        const m = new PIXI.Graphics();
        m.lineStyle({ width: 60, color: 0xe65100 });
        m.beginFill(0xffd54f).drawCircle(jp.x, jp.y, 620).endFill();
        hlLayer.addChild(m);
        break;
      }
    }

    // 沿流向的箭头（选中河段 → 出口）
    const pts = [];
    for (const id of path) {
      const p = network.segs[id].pts;
      for (let j = p.length - 1; j >= 0; j--) {
        if (pts.length && j === p.length - 1) continue; // 去重连接点
        pts.push(p[j]);
      }
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      cum.push(cum[i - 1] + Math.hypot(dx, dy));
    }
    arrowPath = { pts, cum, total: cum[cum.length - 1] };
    const spacing = 1400;
    const n = Math.min(120, Math.floor(arrowPath.total / spacing));
    for (let i = 0; i < n; i++) {
      const a = new PIXI.Sprite(arrowTex);
      a.anchor.set(0.5);
      arrowLayer.addChild(a);
      arrows.push({ s: a, d: i * spacing });
    }
  }

  function posAt(d) {
    const { pts, cum } = arrowPath;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < d) lo = mid + 1; else hi = mid; }
    const i = Math.max(1, lo);
    const t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    const a = pts[i - 1], b = pts[i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, ang: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  let arrowTex = null;
  function arrowTick(dt) {
    if (!arrowPath || !arrows.length) return;
    arrowOffset = (arrowOffset + dt * 14) % 1400;
    for (const a of arrows) {
      const d = a.d + arrowOffset;
      if (d > arrowPath.total) { a.s.visible = false; continue; }
      a.s.visible = true;
      const p = posAt(d);
      a.s.position.set(p.x, p.y);
      a.s.rotation = p.ang;
    }
  }

  // ---------- 险工段图层 ----------
  function buildDangerLayer() {
    const c = new PIXI.Container();
    c.zIndex = 3;
    for (const d of network.dangers) {
      const s = network.segs[d.segId];
      const g = new PIXI.Graphics();
      g.lineStyle({ width: 620, color: DANGER, alpha: 0.9, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
      g.moveTo(s.pts[0].x, s.pts[0].y);
      for (let j = 1; j < s.pts.length; j++) g.lineTo(s.pts[j].x, s.pts[j].y);
      const mid = s.pts[2];
      g.lineStyle({ width: 80, color: 0xffffff });
      g.beginFill(DANGER).drawCircle(mid.x, mid.y, 380).endFill();
      c.addChild(g);
    }
    c.visible = false;
    return c;
  }

  function applyMode() {
    const danger = mode === 'danger';
    if (netLayer) netLayer.alpha = danger ? 0.15 : 1;
    if (rasterSprite) rasterSprite.alpha = danger ? 0.25 : 0.55;
    if (dangerLayer) dangerLayer.visible = danger;
  }

  // ---------- 视图 ----------
  function fitAll() {
    viewport.fitWorld(true);
    viewport.moveCenter(network.bbox.cx, network.bbox.cy);
    fitScale = viewport.scale.x;
    viewport.clampZoom({ minScale: fitScale * 0.6, maxScale: fitScale * 400 });
    labelDirty = true;
  }

  onMount(() => {
    app = new PIXI.Application({
      resizeTo: el,
      background: 0xf4f1ea,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true
    });
    el.appendChild(app.view);
    app.stage.sortableChildren = true;

    viewport = new Viewport({
      screenWidth: el.clientWidth,
      screenHeight: el.clientHeight,
      worldWidth: network.bbox.w,
      worldHeight: network.bbox.h,
      events: app.renderer.events
    });
    viewport.zIndex = 0;
    app.stage.addChild(viewport);
    viewport.drag().pinch().wheel().decelerate({ friction: 0.92 });

    // 底图背景
    const bg = new PIXI.Graphics();
    bg.beginFill(0xf7f5ef).drawRect(network.bbox.x0, network.bbox.y0, network.bbox.w, network.bbox.h).endFill();
    bg.zIndex = 0;
    viewport.addChild(bg);

    rasterSprite = buildRasterSprite(network);
    if (rasterSprite) viewport.addChild(rasterSprite);

    netLayer = buildClassGraphics(network.segs, classify());
    viewport.addChild(netLayer);

    dangerLayer = buildDangerLayer();
    viewport.addChild(dangerLayer);

    hlLayer = new PIXI.Container(); hlLayer.zIndex = 4;
    viewport.addChild(hlLayer);
    arrowLayer = new PIXI.Container(); arrowLayer.zIndex = 5;
    viewport.addChild(arrowLayer);

    // 箭头纹理
    const ag = new PIXI.Graphics();
    ag.beginFill(HIGHLIGHT);
    ag.drawPolygon([160, 0, -100, -110, -40, 0, -100, 110]);
    ag.endFill();
    arrowTex = app.renderer.generateTexture(ag);
    ag.destroy();

    viewport.sortableChildren = true;
    viewport.on('moved', () => { labelDirty = true; });
    viewport.on('clicked', (e) => {
      const tol = Math.max(600, 1400 / viewport.scale.x * fitScale);
      const id = network.nearest(e.world.x, e.world.y, tol);
      selectedId.set(id === -1 ? null : id);
    });

    app.ticker.add(arrowTick);
    app.ticker.add(updateLabels);
    app.renderer.on('resize', (w, h) => { viewport.resize(w, h); labelDirty = true; });

    fitAll(); // 打开先看整条流域

    // store 订阅
    unsubs.push(thresholds.subscribe(v => { thresholdsVal = v; scheduleRebuild(); }));
    unsubs.push(selectedId.subscribe(v => { selId = v; rebuildHighlight(); }));
    unsubs.push(viewMode.subscribe(v => { mode = v; applyMode(); }));
    unsubs.push(focusReq.subscribe(r => {
      if (!r) return;
      viewport.animate({ time: 600, position: new PIXI.Point(r.x, r.y), scale: Math.max(viewport.scale.x, fitScale * 10), ease: 'easeInOutSine' });
    }));
    unsubs.push(mapCmd.subscribe(cmd => {
      if (!cmd) return;
      if (cmd.type === 'fit') fitAll();
      else if (cmd.type === 'rotate') {
        // 绕屏幕中心旋转（pixi-viewport 的 center/moveCenter 不考虑旋转，需手动补偿）
        const cx = viewport.screenWidth / 2, cy = viewport.screenHeight / 2;
        const before = viewport.toWorld(cx, cy);
        viewport.rotation += cmd.deg * Math.PI / 180;
        const t = viewport.rotation, s = viewport.scale.x;
        const cos = Math.cos(t), sin = Math.sin(t);
        viewport.position.set(cx - s * (cos * before.x - sin * before.y), cy - s * (sin * before.x + cos * before.y));
        labelDirty = true;
      }
      else if (cmd.type === 'export') exportMapImage(app, network, thresholdsVal, cmd.kind, cmd.version);
      mapCmd.set(null);
    }));
  });

  onDestroy(() => {
    unsubs.forEach(u => u());
    clearTimeout(rebuildTimer);
    if (app) app.destroy(true, { children: true, texture: false });
  });
</script>

<div class="map" bind:this={el}></div>

<style>
  .map { width: 100%; height: 100%; position: relative; overflow: hidden; }
  .map :global(canvas) { display: block; }
</style>
