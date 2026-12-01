/*
 * MECHA APP — bootstrap PixiJS + pixi-viewport, wire the HUD and the single
 * scalar lever state u to the kinematics model and the scene.
 */
(async function () {
  'use strict';
  const MK = window.MECHA_KIN;
  const D = window.MECHA_DRAW;
  const R = window.MECHA_RENDER;

  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function toast(msg, ms = 4200) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }
  window.__mechaToast = toast;

  if (!window.PIXI) { toast('PixiJS 未能加载（vendor/pixi.min.js）', 12000); return; }
  if (!window.pixi_viewport || !window.pixi_viewport.Viewport) {
    toast('pixi-viewport 未能加载（vendor/pixi-viewport.umd.js）', 12000);
    return;
  }

  const PIXI = window.PIXI;
  const { Viewport } = window.pixi_viewport;
  const { clamp } = MK;

  /* ---------------- Pixi application ---------------- */
  const app = new PIXI.Application();
  try {
    await app.init({
      resizeTo: window,
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      preference: 'webgl',
    });
  } catch (err) {
    toast('WebGL 初始化失败：' + (err && err.message ? err.message : err), 12000);
    throw err;
  }
  document.getElementById('stage-host').appendChild(app.canvas);
  app.canvas.style.touchAction = 'none';

  /* ---------------- pixi-viewport ---------------- */
  const viewport = new Viewport({
    screenWidth: window.innerWidth,
    screenHeight: window.innerHeight,
    worldWidth: MK.WORLD.w,
    worldHeight: MK.WORLD.h,
    events: app.renderer.events,
    ticker: app.ticker,
    passiveWheel: true,
  });
  app.stage.addChild(viewport);
  viewport.drag({ threshold: 6 });
  viewport.pinch();
  viewport.wheel();
  viewport.clampZoom({ minScale: 0.12, maxScale: 4.5 });

  // Frame the whole machine inside the HUD-free rectangle (desktop), or the
  // full viewport on narrow screens where the HUD collapses.
  // Content bounding rect in world coords (machine + lever, not the full
  // 2200x1300 world) used for initial/reset framing.
  const FIT = { x: 220, y: 170, w: 1560, h: 1060 };

  function fitView() {
    const w = window.innerWidth, h = window.innerHeight;
    let rx, ry, rw, rh;
    if (w < 860) {
      rx = 10; ry = 64; rw = w - 20; rh = h - 64 - 172;
    } else {
      rx = 18; ry = 84; rw = w - 350; rh = h - 84 - 104;
    }
    const s = Math.min(rw / FIT.w, rh / FIT.h);
    viewport.scale.set(s);
    viewport.x = rx + (rw - FIT.w * s) / 2 - FIT.x * s;
    viewport.y = ry + (rh - FIT.h * s) / 2 - FIT.y * s;
  }
  fitView();

  window.addEventListener('resize', () => {
    viewport.resize(window.innerWidth, window.innerHeight);
  });

  /* ---------------- model + scene ---------------- */
  const model = MK.buildModel();
  let selected = null;
  let lastState = model.evaluate(0);

  const scene = R.createMechaScene({
    PIXI, viewport, events: app.renderer.events, canvas: app.canvas, model,
    handlers: {
      onSelectGear: (i) => selectGear(i),
      setU: (v) => setU(v, 'lever'),
      onLeverDragStart: () => setAuto(false),
      onLeverDragEnd: () => {},
    },
  });

  /* ---------------- HUD: gear chips ---------------- */
  const chipsEl = document.getElementById('gear-chips');
  model.gears.forEach((g, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gear-chip';
    b.dataset.i = String(i);
    b.textContent = `G${i}·${g.z}齿`;
    b.title = `${g.name}（${g.z} 齿）`;
    b.addEventListener('click', () => selectGear(i));
    chipsEl.appendChild(b);
  });

  /* ---------------- HUD: timeline rows ---------------- */
  const tlEl = document.getElementById('tl-stages');
  const rows = model.stages.map((s, i) => {
    const li = document.createElement('li');
    li.className = 'tl-stage locked';
    li.style.setProperty('--c', s.colorCss);
    li.innerHTML =
      `<span class="tl-idx">${i + 1}</span>` +
      `<span class="tl-name">${s.name}<small>${s.role} · G${s.gearIndex} · ${model.gears[s.gearIndex].z}齿</small></span>` +
      `<span class="tl-state">卡榫锁定</span>` +
      `<span class="tl-bar"><i></i></span>`;
    tlEl.appendChild(li);
    return {
      li,
      state: li.querySelector('.tl-state'),
      bar: li.querySelector('.tl-bar i'),
    };
  });

  /* ---------------- HUD: inspector refs ---------------- */
  const ins = {
    dot: document.getElementById('ins-dot'),
    title: document.getElementById('ins-title'),
    sub: document.getElementById('ins-sub'),
    z: document.getElementById('ins-z'),
    ratio: document.getElementById('ins-ratio'),
    dir: document.getElementById('ins-dir'),
    omega: document.getElementById('ins-omega'),
    theta: document.getElementById('ins-theta'),
    phase: document.getElementById('ins-phase'),
  };
  const STATUS_TEXT = {
    locked: '卡榫锁定',
    moving: '展开中…',
    locking: '到位卡榫入位',
    done: '已到位 · 卡榫锁死',
  };

  function selectGear(i) {
    selected = i;
    scene.setSelected(i);
    document.querySelectorAll('.gear-chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.i) === i));
    const panel = document.getElementById('inspector');
    const toggle = document.getElementById('ins-toggle');
    if (i === null || i === undefined) {
      ins.dot.classList.remove('live');
      return;
    }
    ins.dot.classList.add('live');
    // on narrow screens the inspector is a collapsible sheet — open it on pick
    panel.classList.add('open');
    if (toggle) toggle.textContent = '收起';
    // the first gear pick means the hint toast has served its purpose
    toastEl.hidden = true;
    clearTimeout(toastTimer);
    updateInspector(lastState);
  }

  document.getElementById('ins-toggle').addEventListener('click', () => {
    const panel = document.getElementById('inspector');
    const open = panel.classList.toggle('open');
    document.getElementById('ins-toggle').textContent = open ? '收起' : '读数';
  });

  const omegaSmooth = model.gears.map(() => 0);
  const prevPsi = model.gears.map((g) => g.phase);
  let prevOmegaT = performance.now();

  function updateInspector(st) {
    if (selected === null) return;
    const g = st.gears[selected];
    const def = MK.GEAR_DEFS[selected];
    ins.title.textContent = `G${selected} · ${g.name}`;
    ins.sub.textContent = def.desc;
    ins.z.innerHTML = `${g.z} <span class="unit">齿</span>`;
    ins.ratio.innerHTML = `${model.gears[0].z} : ${g.z}` +
      ` <span class="unit">i=${g.ratioToInput.toFixed(2)}</span>`;
    let dirTxt;
    if (selected === 0) dirTxt = '输入件 · 曲柄';
    else dirTxt = (selected % 2 === 1 ? '与 G0 反向' : '与 G0 同向');
    const arrow = Math.abs(g.deltaDeg) < 0.05 ? '· 起点' : (g.deltaDeg > 0 ? '↻ 顺时针' : '↺ 逆时针');
    ins.dir.textContent = `${dirTxt} ${arrow}`;
    const w = Math.abs(omegaSmooth[selected]);
    ins.omega.innerHTML = `${w.toFixed(1)} <span class="unit">°/s · ${(w / 6).toFixed(2)} rpm</span>`;
    const sign = g.deltaDeg >= 0 ? '+' : '';
    ins.theta.textContent = `${sign}${g.deltaDeg.toFixed(1)}°`;
    ins.phase.textContent = `${g.psiDeg.toFixed(1)}°`;
  }

  function updateTimeline(st) {
    for (let i = 0; i < rows.length; i++) {
      const s = st.stages[i], r = rows[i];
      r.li.className = `tl-stage ${s.status}`;
      r.bar.style.width = `${(s.prog * 100).toFixed(1)}%`;
      const txt = STATUS_TEXT[s.status] || s.status;
      if (r.state.textContent !== txt) r.state.textContent = txt;
    }
    document.getElementById('tl-front').textContent = `拉杆行程 ${(st.u * 100).toFixed(0)}%`;
  }

  /* ---------------- controls / state ---------------- */
  const uRange = document.getElementById('u-range');
  const uVal = document.getElementById('u-val');
  const btnAuto = document.getElementById('btn-auto');
  const btnPause = document.getElementById('btn-pause');
  const btnReset = document.getElementById('btn-reset');
  const btnView = document.getElementById('btn-view');
  const speedSel = document.getElementById('speed-sel');

  let u = 0;
  let auto = false;
  let autoDur = Number(speedSel.value);
  let autoStartT = 0;
  let autoBaseU = 0;

  function setU(v, source) {
    u = clamp(v, 0, 1);
    if (source === 'lever') setAuto(false);
    uRange.value = String(Math.round(u * 1000));
    uVal.textContent = `${(u * 100).toFixed(1)}%`;
  }
  function setAuto(on) {
    auto = on;
    btnAuto.classList.toggle('playing', on);
    btnAuto.textContent = on ? '⏸ 演示进行中' : '▶ 自动慢推';
    btnPause.disabled = !on;
    if (on) {
      if (u >= 0.999) { u = 0; uRange.value = '0'; uVal.textContent = '0.0%'; }
      // wall-clock timeline: the sequence always takes autoDur seconds even
      // if the renderer drops frames (the mechanism mapping itself is pure
      // geometry evaluated from u every frame).
      autoBaseU = u;
      autoStartT = performance.now();
    }
  }

  btnAuto.addEventListener('click', () => setAuto(!auto));
  btnPause.addEventListener('click', () => setAuto(false));
  btnReset.addEventListener('click', () => { setAuto(false); setU(0); });
  btnView.addEventListener('click', fitView);
  uRange.addEventListener('input', () => { setAuto(false); setU(Number(uRange.value) / 1000); });
  speedSel.addEventListener('change', () => { autoDur = Number(speedSel.value); });

  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (/INPUT|SELECT|BUTTON|TEXTAREA/.test(tag)) return;
    if (e.code === 'Space') { e.preventDefault(); setAuto(!auto); }
    else if (e.key === 'ArrowLeft') { setAuto(false); setU(u - 0.01); }
    else if (e.key === 'ArrowRight') { setAuto(false); setU(u + 0.01); }
    else if (e.key.toLowerCase() === 'r') { setAuto(false); setU(0); }
  });

  /* ---------------- URL hash + test hook ---------------- */
  const hash = {};
  location.hash.replace(/^#/, '').split('&').forEach((kv) => {
    const [k, v] = kv.split('='); if (k) hash[k] = decodeURIComponent(v || '');
  });
  if (hash.u !== undefined) u = clamp(Number(hash.u) || 0, 0, 1);
  if (hash.sel !== undefined) setTimeout(() => selectGear(Number(hash.sel) || 0), 300);
  uRange.value = String(Math.round(u * 1000));
  uVal.textContent = `${(u * 100).toFixed(1)}%`;

  window.__mecha = {
    setU: (v) => { setAuto(false); setU(Number(v)); },
    getU: () => u,
    select: selectGear,
    state: () => lastState,
    model,
    scene,
    viewport,
  };

  /* ---------------- main loop ---------------- */
  let last = performance.now();
  let completeAnnounced = false;
  app.ticker.add(() => {
    const now = performance.now();
    let dt = (now - last) / 1000;
    last = now;
    dt = Math.min(dt, 0.05);

    if (auto) {
      const elapsed = (now - autoStartT) / 1000;
      const span = autoDur / 1000;
      u = clamp(autoBaseU + (elapsed / span) * (1 - autoBaseU), 0, 1);
      uRange.value = String(Math.round(u * 1000));
      uVal.textContent = `${(u * 100).toFixed(1)}%`;
      if (u >= 1) {
        setAuto(false);
        if (!completeAnnounced) {
          completeAnnounced = true;
          toast('变形完成：五级装甲全部到位并由卡榫锁死 —— 人形 → 战车形态', 6000);
        }
      }
    } else if (u < 0.999) {
      completeAnnounced = false;
    }

    const st = model.evaluate(u);
    lastState = st;

    // instantaneous gear angular speed (finite difference, smoothed, deg/s)
    for (let i = 0; i < st.gears.length; i++) {
      const psi = st.gears[i].psi;
      const inst = ((psi - prevPsi[i]) / Math.max(dt, 1e-3)) * MK.R2D;
      prevPsi[i] = psi;
      omegaSmooth[i] = omegaSmooth[i] * 0.82 + inst * 0.18;
    }

    const du = Math.abs(u - (window.__lastU || 0));
    window.__lastU = u;
    const motion = du / Math.max(dt, 1e-3) > 0.03;

    scene.update(st, now / 1000, dt, motion);
    updateTimeline(st);
    if (selected !== null) updateInspector(st);
  });

  setTimeout(() => toast('拖动场景中琥珀色「变形拉杆」，或点击「自动慢推」观看动力逐节传到末端装甲', 8000), 600);
})().catch((err) => {
  console.error(err);
  const t = document.getElementById('toast');
  t.hidden = false;
  t.textContent = '应用初始化失败：' + (err && err.message ? err.message : err);
});
