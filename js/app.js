/*
 * app.js — 观察台交互与面板逻辑
 */
(function () {
  'use strict';
  const G = window.SunGeo;
  const L = window.SET_LAYOUT;
  const Stage = window.StageScene;
  const $ = (id) => document.getElementById(id);

  const state = {
    time: L.initialTime,
    selected: {
      buildingId: L.defaultSelection.buildingId,
      point: { x: L.defaultSelection.x, y: L.defaultSelection.y, z: L.defaultSelection.z },
    },
    analysis: null,
    highlightId: null,
    playing: false,
    rafQueued: false,
    cam: null,
  };

  /* ---------------- 天空配色（随太阳高度插值） ---------------- */
  const SKY_KEYS = [
    { h: -12, stops: ['#070b1c', '#131c3e', '#232c4e'] },
    { h: 2,   stops: ['#2a2350', '#7c4a6e', '#e0835a'] },
    { h: 9,   stops: ['#2f5f9e', '#8fb0d8', '#f6c98f'] },
    { h: 17.6, stops: ['#2b5d9e', '#79a9dd', '#ecc9a2'] },
    { h: 32,  stops: ['#1f6fb8', '#69b3e7', '#d4ecf8'] },
  ];
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixHex(a, b, t) {
    const ca = hexToRgb(a), cb = hexToRgb(b);
    const c = ca.map((v, i) => Math.round(v + (cb[i] - v) * t));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  function skyCss(sun) {
    const h = sun.hDeg;
    let i = 0;
    while (i < SKY_KEYS.length - 2 && h > SKY_KEYS[i + 1].h) i++;
    const k0 = SKY_KEYS[i], k1 = SKY_KEYS[i + 1];
    const t = G.clamp((h - k0.h) / (k1.h - k0.h), 0, 1);
    const s = k0.stops.map((c, j) => mixHex(c, k1.stops[j], t));
    return `linear-gradient(180deg, ${s[0]} 0%, ${s[1]} 52%, ${s[2]} 100%)`;
  }

  /* ---------------- 主 Fabric 画布 ---------------- */
  const stageEl = $('stage');
  const wrapEl = $('stageWrap');
  const fc = new fabric.Canvas(stageEl, { selection: false, preserveObjectStacking: true });

  function sizeMain() {
    const w = wrapEl.clientWidth, h = wrapEl.clientHeight;
    if (w > 0 && h > 0) fc.setDimensions({ width: w, height: h });
  }
  sizeMain();

  function doRender() {
    state.cam = Stage.renderScene(fc, L, state);
    updateHUD();
    updateChartMarker();
    updateSky();
  }
  function requestRender() {
    if (state.rafQueued) return;
    state.rafQueued = true;
    requestAnimationFrame(() => { state.rafQueued = false; doRender(); });
  }

  const resizeObserver = new ResizeObserver(() => {
    clearTimeout(resizeObserver._t);
    resizeObserver._t = setTimeout(() => {
      sizeMain(); requestRender();
      miniViews.forEach((m) => m.render());
    }, 150);
  });
  resizeObserver.observe(wrapEl);

  /* 点击楼顶 → 反投影到该楼屋顶平面 → 选中分析 */
  fc.on('mouse:down', (opt) => {
    const target = opt.target;
    if (target && target.roofMeta) {
      const bid = target.roofMeta.buildingId;
      const b = L.buildings.find((x) => x.id === bid);
      if (!b || !state.cam) return;
      const rect = stageEl.getBoundingClientRect();
      const sx = (opt.e.clientX || 0) - rect.left;
      const sy = (opt.e.clientY || 0) - rect.top;
      const P = G.unprojectRoof(state.cam, sx, sy, b.h);
      selectRoof(bid, P);
    }
  });

  /* ---------------- 时间状态 ---------------- */
  const timeRange = $('timeRange');
  const clockBig = $('clockBig');

  function setTime(t, opts) {
    opts = opts || {};
    state.time = G.clamp(t, L.timeRange.min, L.timeRange.max);
    timeRange.value = state.time.toFixed(2);
    clockBig.textContent = G.fmtClock(state.time);
    const pct = ((state.time - L.timeRange.min) / (L.timeRange.max - L.timeRange.min)) * 100;
    timeRange.style.background =
      `linear-gradient(90deg, #f0a83a 0%, #ffd166 ${pct}%, rgba(255,255,255,0.12) ${pct}%)`;
    document.querySelectorAll('.btn-preset').forEach((btn) => {
      btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.time) - state.time) < 0.02);
    });
    requestRender();
    if (!opts.noUrl) syncURL();
  }

  timeRange.addEventListener('input', () => {
    setPlaying(false);
    setTime(parseFloat(timeRange.value));
  });

  /* 自动扫日 */
  const playBtn = $('playBtn');
  let lastTs = null;
  function playTick(ts) {
    if (!state.playing) return;
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    let t = state.time + dt * 0.85; // 约 16 秒扫完白天
    if (t >= L.timeRange.max) {
      t = L.timeRange.max;
      setTime(t);
      setPlaying(false);
      return;
    }
    state.time = t;
    timeRange.value = t.toFixed(2);
    clockBig.textContent = G.fmtClock(t);
    const pct = ((t - L.timeRange.min) / (L.timeRange.max - L.timeRange.min)) * 100;
    timeRange.style.background =
      `linear-gradient(90deg, #f0a83a 0%, #ffd166 ${pct}%, rgba(255,255,255,0.12) ${pct}%)`;
    requestRender();
    syncURL();
    requestAnimationFrame(playTick);
  }
  function setPlaying(p) {
    state.playing = p;
    playBtn.classList.toggle('playing', p);
    $('playIcon').textContent = p ? '⏸' : '▶';
    $('playLabel').textContent = p ? '暂停扫日' : '自动扫日';
    if (p) { lastTs = null; requestAnimationFrame(playTick); }
  }
  playBtn.addEventListener('click', () => setPlaying(!state.playing));

  /* 预置时刻 */
  document.querySelectorAll('.btn-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlaying(false);
      setTime(parseFloat(btn.dataset.time));
    });
  });
  document.querySelectorAll('.compare-item').forEach((card) => {
    card.addEventListener('click', () => {
      setPlaying(false);
      setTime(parseFloat(card.dataset.time));
      wrapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  /* 方向键微调 */
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setPlaying(false);
      const step = e.shiftKey ? 0.5 : 0.1;
      setTime(state.time + (e.key === 'ArrowRight' ? step : -step));
    }
  });

  /* ---------------- HUD / 读数 ---------------- */
  function currentSun() { return G.solarPosition(L.latDeg, L.dayOfYear, state.time); }

  function liveBlocker(P, sun, excludeId) {
    let best = null, bestT = Infinity;
    for (const pc of L.pieces) {
      if (pc.id === excludeId) continue;
      const hit = G.rayPiece(P, sun.u, pc, L);
      if (hit !== null && hit < bestT) { bestT = hit; best = pc; }
    }
    return best;
  }

  function updateHUD() {
    const sun = currentSun();
    const day = sun.hDeg > 0.2;
    $('hudTime').textContent = G.fmtClock(state.time);
    $('hudAlt').textContent = sun.hDeg.toFixed(1) + '°';
    $('hudAz').textContent = sun.azDeg.toFixed(1) + '° ' + G.compassLabel(sun.azDeg);
    $('roAlt').textContent = sun.hDeg.toFixed(1) + '°';
    $('altBar').style.width = G.clamp(((sun.hDeg + 6) / 40) * 100, 3, 100) + '%';
    $('roAz').textContent = sun.azDeg.toFixed(1) + '°';
    $('roCompass').textContent = G.compassLabel(sun.azDeg) + ' · 北 0° 顺时针';
    $('cmpNeedle').setAttribute('transform', `rotate(${sun.azDeg.toFixed(1)} 32 32)`);

    if (day) {
      const ro = G.monsterShadowReadout(L, sun);
      $('hudShadow').textContent = ro.length.toFixed(1) + ' 单位';
      $('roShadow').textContent = ro.length.toFixed(1) + ' 模型米';
      $('roShadowMul').textContent = `= ${ro.multiplier.toFixed(2)}× 皮套身高 ${ro.topY.toFixed(1)}（L=H·cot h）`;
    } else {
      $('hudShadow').textContent = '夜间';
      $('roShadow').textContent = '—';
      $('roShadowMul').textContent = '太阳在地平线以下，无投影';
    }

    // 选中楼顶此刻日照状态
    const pill = $('selStatusPill'), pillText = $('selStatusText');
    const roStatus = $('roRoofStatus');
    pill.className = 'status-pill';
    roStatus.className = 'ro-status';
    if (!state.selected) {
      pill.classList.add('night'); pillText.textContent = '未选择楼顶';
      roStatus.textContent = '点击画布楼顶'; roStatus.classList.add('night');
      return;
    }
    if (!day) {
      pill.classList.add('night'); pillText.textContent = `此刻 ${G.fmtClock(state.time)} 为夜间`;
      roStatus.textContent = '夜间 · 无直射日照'; roStatus.classList.add('night');
    } else {
      const blocker = liveBlocker(state.selected.point, sun, state.selected.buildingId);
      if (blocker) {
        pill.classList.add('blocked');
        pillText.textContent = `此刻被「${blocker.name}」遮挡`;
        roStatus.textContent = `被「${blocker.name}」遮挡`;
        roStatus.classList.add('blocked');
      } else {
        pill.classList.add('ok');
        pillText.textContent = '此刻该楼顶日照中';
        roStatus.textContent = '日照中（射线无布景相交）';
        roStatus.classList.add('ok');
      }
    }
  }

  function updateSky() {
    wrapEl.style.background = skyCss(currentSun());
  }

  /* ---------------- 遮挡分析面板 + SVG 图表 ---------------- */
  const CH = { VW: 1060, VH: 408, X0: 128, X1: 1044 };
  const hx = (h) => CH.X0 + (h / 24) * (CH.X1 - CH.X0);
  // 高度角曲线只占用顶部带状区（h∈[-6,36] 映射到 y∈[58,12]）
  const yAlt = (h) => 58 - ((h + 6) / 42) * 46;

  function selectRoof(buildingId, point) {
    const b = L.buildings.find((x) => x.id === buildingId);
    if (!b) return;
    const P = point || { x: (b.x0 + b.x1) / 2, y: b.h, z: (b.z0 + b.z1) / 2 };
    P.x = G.clamp(P.x, b.x0 + 0.2, b.x1 - 0.2);
    P.z = G.clamp(P.z, b.z0 + 0.2, b.z1 - 0.2);
    P.y = b.h;
    state.selected = { buildingId, point: P };
    state.analysis = G.analyzeRoofPoint(P, L, { excludeId: buildingId });
    renderAnalysisPanel(b, P);
    requestRender();
    syncURL();
  }

  function mergeEff(intervals, gap) {
    const sorted = intervals.slice().sort((a, b) => a.start - b.start);
    const out = [];
    for (const iv of sorted) {
      const last = out[out.length - 1];
      if (last && iv.blockerId === last.blockerId && iv.start - last.end <= gap) {
        last.end = Math.max(last.end, iv.end);
      } else {
        out.push({ ...iv });
      }
    }
    return out;
  }

  function renderAnalysisPanel(b, P) {
    $('selName').textContent = `${b.name} · 屋顶观察点`;
    $('selCoord').textContent =
      `世界坐标 x=${P.x.toFixed(1)} ｜ 屋面高 y=${P.y.toFixed(0)} ｜ 纵深 z=${P.z.toFixed(1)}`;

    // 区间列表
    const list = $('intervalList');
    const eff = mergeEff(state.analysis.effective, 0.1);
    if (!eff.length) {
      list.innerHTML = '<div class="iv-empty">当天日出至日落，该点的太阳射线均不与任何布景相交——<br/>全天无遮挡，日照充足。</div>';
    } else {
      list.innerHTML = eff.map((iv) => {
        const dur = Math.round((iv.end - iv.start) * 60);
        const mid = (iv.start + iv.end) / 2;
        return `<button class="iv-item" type="button" data-mid="${mid.toFixed(3)}" data-id="${iv.blockerId}">
          <span class="iv-bar" style="background:${iv.color}"></span>
          <span class="iv-main">
            <span class="iv-time">${G.fmtClock(iv.start)} – ${G.fmtClock(iv.end)} <small style="color:var(--fg-faint)">(${dur} 分钟)</small></span>
            <span class="iv-name">被「${iv.name}」遮挡 · 点击跳转</span>
          </span>
        </button>`;
      }).join('');
      list.querySelectorAll('.iv-item').forEach((item) => {
        item.addEventListener('click', () => {
          setPlaying(false);
          setTime(parseFloat(item.dataset.mid));
          flashHighlight(item.dataset.id);
        });
      });
    }

    renderChartSVG();
  }

  function renderChartSVG() {
    const a = state.analysis;
    const ss = G.solarPosition(L.latDeg, L.dayOfYear, 12);
    const parts = a.perPiece;

    let svg = '';
    // 夜间底纹
    svg += `<rect class="chart-night" x="${CH.X0}" y="6" width="${hx(ss.sunrise) - CH.X0}" height="372" rx="6"/>`;
    svg += `<rect class="chart-night" x="${hx(ss.sunset)}" y="6" width="${CH.X1 - hx(ss.sunset)}" height="372" rx="6"/>`;
    // 日出日落线
    for (const t of [ss.sunrise, ss.sunset]) {
      svg += `<line class="chart-sunline" x1="${hx(t)}" y1="6" x2="${hx(t)}" y2="376"><title>${G.fmtClock(t)} 日出/日落</title></line>`;
    }

    // 太阳高度角曲线（只画白天段，避免夜间负值把曲线拖进行带）
    const baseY = yAlt(0);
    const dayPts = a.curve.filter((p) => p.h > -0.5);
    const curvePts = dayPts.filter((_, i) => i % 5 === 0 || i === dayPts.length - 1);
    const lineD = curvePts.map((p, i) => `${i ? 'L' : 'M'}${hx(p.t).toFixed(1)} ${yAlt(p.h).toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${hx(curvePts[curvePts.length - 1].t).toFixed(1)} ${baseY.toFixed(1)} L${hx(curvePts[0].t).toFixed(1)} ${baseY.toFixed(1)} Z`;
    svg += `<path class="chart-curve-area" d="${areaD}"/>`;
    svg += `<path class="chart-curve" d="${lineD}"/>`;
    svg += `<circle id="chartAltDot" cx="${hx(state.time)}" cy="${G.clamp(yAlt(currentSun().hDeg), 12, 372)}" r="4" fill="#ffd166" stroke="#1a1408" stroke-width="1.5"/>`;
    svg += `<text x="${CH.X0 + 6}" y="20" class="chart-axis" fill="#ffb347">太阳高度角 h</text>`;

    // 综合行
    svg += `<text x="${CH.X0 - 10}" y="88" text-anchor="end" class="chart-row-label" style="fill:#ffd166;font-weight:700">综合遮挡</text>`;
    svg += `<rect x="${CH.X0}" y="76" width="${CH.X1 - CH.X0}" height="15" rx="7.5" fill="rgba(255,255,255,0.06)"/>`;
    for (const iv of a.effective) {
      const x = hx(iv.start), w = Math.max(1.6, hx(iv.end) - x);
      svg += `<rect class="chart-seg" x="${x.toFixed(1)}" y="77" width="${w.toFixed(1)}" height="13" rx="3" fill="${iv.color}"
        data-id="${iv.blockerId}" data-start="${iv.start}" data-end="${iv.end}">
        <title>${G.fmtClock(iv.start)}–${G.fmtClock(iv.end)} ${iv.name}</title></rect>`;
    }

    // 逐块行（13 行：11 栋楼 + 塔吊 + 怪兽）
    parts.forEach((pp, i) => {
      const cy = 112 + i * 21;
      const piece = L.pieces[i];
      svg += `<text x="${CH.X0 - 10}" y="${cy + 4}" text-anchor="end" class="chart-row-label">${piece.short}</text>`;
      svg += `<rect x="${CH.X0}" y="${cy - 7}" width="${CH.X1 - CH.X0}" height="14" rx="7" fill="rgba(255,255,255,0.05)"/>`;
      for (const iv of pp.intervals) {
        const x = hx(iv.start), w = Math.max(1.4, hx(iv.end) - x);
        svg += `<rect class="chart-seg" x="${x.toFixed(1)}" y="${cy - 6}" width="${w.toFixed(1)}" height="12" rx="3" fill="${pp.color}"
          data-id="${pp.id}" data-start="${iv.start}" data-end="${iv.end}">
          <title>${pp.name} ${G.fmtClock(iv.start)}–${G.fmtClock(iv.end)}</title></rect>`;
      }
    });

    // X 轴刻度
    for (let h = 0; h <= 24; h += 2) {
      svg += `<text x="${hx(h)}" y="394" text-anchor="middle" class="chart-axis">${String(h).padStart(2, '0')}</text>`;
    }

    // 当前时间标记
    svg += `<g id="chartMarker">
      <rect id="markerBg" x="0" y="2" width="52" height="17" rx="8" fill="#ffd166"/>
      <text id="markerText" x="26" y="14.5" text-anchor="middle" class="chart-marker-label">08:00</text>
      <line id="markerLine" class="chart-marker-line" x1="0" y1="20" x2="0" y2="380"/>
    </g>`;

    chartEl.innerHTML = svg;

    // 标记初始位置
    updateChartMarker();
  }

  /* 图表交互只绑定一次：SVG 根节点持久存在，内部色块随选中点重建，全部用事件委托 */
  const chartEl = $('chart');
  let chartDragging = false;
  function chartHourFromEvent(e) {
    const pt = chartEl.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const ctm = chartEl.getScreenCTM();
    if (!ctm) return state.time;
    const loc = pt.matrixTransform(ctm.inverse());
    return G.clamp(((loc.x - CH.X0) / (CH.X1 - CH.X0)) * 24, L.timeRange.min, L.timeRange.max);
  }
  function bindChartInteractions() {
    chartEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.chart-seg')) return; // 交给 click
      chartDragging = true;
      try { chartEl.setPointerCapture(e.pointerId); } catch (_) {}
      setPlaying(false);
      setTime(chartHourFromEvent(e));
    });
    chartEl.addEventListener('pointermove', (e) => {
      if (chartDragging) setTime(chartHourFromEvent(e), { noUrl: true });
    });
    const endDrag = () => { if (chartDragging) { chartDragging = false; syncURL(); } };
    chartEl.addEventListener('pointerup', endDrag);
    chartEl.addEventListener('pointercancel', endDrag);

    // 段点击 → 跳到时段中点并联动画布高亮
    chartEl.addEventListener('click', (e) => {
      const seg = e.target.closest('.chart-seg');
      if (!seg) return;
      const mid = (parseFloat(seg.dataset.start) + parseFloat(seg.dataset.end)) / 2;
      setPlaying(false);
      setTime(mid);
      flashHighlight(seg.dataset.id);
    });
    // 悬停色块 → 画布对应布景高亮
    chartEl.addEventListener('mouseover', (e) => {
      const seg = e.target.closest('.chart-seg');
      if (seg) { state.highlightId = seg.dataset.id; requestRender(); }
    });
    chartEl.addEventListener('mouseout', (e) => {
      if (e.target.closest('.chart-seg')) { state.highlightId = null; requestRender(); }
    });
  }

  function updateChartMarker() {
    const line = $('markerLine'), bg = $('markerBg'), txt = $('markerText');
    if (!line) return;
    const x = hx(state.time);
    line.setAttribute('x1', x); line.setAttribute('x2', x);
    txt.textContent = G.fmtClock(state.time);
    const w = 52;
    bg.setAttribute('x', G.clamp(x - w / 2, CH.X0 - 4, CH.X1 - w + 4));
    txt.setAttribute('x', parseFloat(bg.getAttribute('x')) + w / 2);
    const dot = $('chartAltDot');
    if (dot) {
      const sun = currentSun();
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', G.clamp(yAlt(sun.hDeg), 12, 372));
      dot.style.display = sun.hDeg > -6 ? '' : 'none';
    }
  }

  let highlightTimer = null;
  function flashHighlight(id) {
    state.highlightId = id;
    requestRender();
    clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => { state.highlightId = null; requestRender(); }, 2800);
  }

  /* ---------------- 双时刻对照小画布（按容器宽度定尺寸，resize 重绘） ---------------- */
  const miniViews = [];
  function buildMini(canvasId, wrapId, time, capId, landing) {
    const el = $(canvasId), wrap = $(wrapId);
    const mc = new fabric.Canvas(el, { selection: false });
    const sun = G.solarPosition(L.latDeg, L.dayOfYear, time);
    const ro = G.monsterShadowReadout(L, sun);
    wrap.style.background = skyCss(sun);
    $(capId).innerHTML =
      `<span style="font-family:var(--mono);color:var(--fg)">h=${sun.hDeg.toFixed(1)}° · az=${sun.azDeg.toFixed(1)}°（${G.compassLabel(sun.azDeg)}）· L=${ro.length.toFixed(1)}</span><br/>${landing}`;
    const render = () => {
      const w = Math.max(260, Math.round(wrap.clientWidth || 720));
      const h = Math.round(w * 420 / 760); // 保持 760:420 设计比例
      mc.setDimensions({ width: w, height: h });
      Stage.renderScene(mc, L, { time, selected: null, highlightId: null });
    };
    render();
    miniViews.push({ wrap, render });
  }
  buildMini('miniMorning', 'miniWrapMorning', 9, 'capMorning',
    '长影沿地面扫过西簇，兽影上部爬上「西北高塔」南立面，余影擦过西角楼东缘。');
  buildMini('miniEvening', 'miniWrapEvening', 15, 'capEvening',
    '镜像方向的长影扫过东簇，落在「东北高塔」南立面，并搭上「中央主楼」东缘——落点楼面与上午不同。');

  /* ---------------- URL 深链 / 初始化 ---------------- */
  function syncURL() {
    try {
      const roof = state.selected ? state.selected.buildingId : '';
      const t = G.fmtClock(state.time);
      history.replaceState(null, '', `?time=${encodeURIComponent(t)}&roof=${roof}`);
    } catch (_) { /* file:// 下某些环境限制 history，忽略 */ }
  }

  function applyDeepLink() {
    const q = new URLSearchParams(location.search);
    const roofId = q.get('roof');
    if (roofId && L.buildings.some((b) => b.id === roofId)) {
      const b = L.buildings.find((x) => x.id === roofId);
      selectRoof(roofId, { x: (b.x0 + b.x1) / 2, y: b.h, z: (b.z0 + b.z1) / 2 });
    } else {
      selectRoof(L.defaultSelection.buildingId, null);
    }
    const tq = q.get('time');
    if (tq) {
      let t = null;
      if (/^\d+(\.\d+)?$/.test(tq)) t = parseFloat(tq);
      else {
        const m = tq.match(/^(\d{1,2}):(\d{2})$/);
        if (m) t = parseInt(m[1], 10) + parseInt(m[2], 10) / 60;
      }
      if (t !== null) setTime(t, { noUrl: true });
    } else {
      setTime(state.time, { noUrl: true });
    }
  }

  // 初始渲染 + 面板
  bindChartInteractions();
  setTime(state.time, { noUrl: true });
  applyDeepLink();
  // 首帧后再校正一次尺寸（字体/滚动条可能影响布局）
  setTimeout(() => { sizeMain(); requestRender(); miniViews.forEach((m) => m.render()); }, 350);

  // 调试/自动化钩子
  window.__obs = {
    get cam() { return state.cam; },
    get state() { return state; },
    fc, L, G,
  };
})();
