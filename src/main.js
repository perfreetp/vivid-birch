import { Application, Graphics, Container } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import {
  createState, Timeline, metrics, tickCollapse, criticalRpm,
  STAGES, N_RINGS,
} from './sim.js';

// ---------- 常量 ----------
const DISC_R = 92;
const CLAY_COLOR = 0xb56a3c;
const CLAY_DARK = 0x7e4526;
const CLAY_LIGHT = 0xd98e5c;
const CRACK_COLOR = 0x2e1c12;
const SPLAT_COLOR = 0xa85f35;

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------- 应用 / 视口 ----------
const app = new Application();
await app.init({
  background: '#141210',
  resizeTo: $('stage'),
  antialias: true,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  autoDensity: true,
});
$('stage').appendChild(app.canvas);

const viewport = new Viewport({
  screenWidth: window.innerWidth,
  screenHeight: window.innerHeight,
  events: app.renderer.events,
});
app.stage.addChild(viewport);
viewport
  .drag({ mouseButtons: 'all' })
  .wheel({ smooth: 8, center: { x: 0, y: 0 } })
  .pinch()
  .decelerate()
  .clamp({ left: -320, top: -420, right: 320, bottom: 360 })
  .clampZoom({ minScale: 0.45, maxScale: 3.2 });
viewport.setZoom(1.1, true);
window.__viewport = viewport; // 仅供自动化测试读取变换

window.addEventListener('resize', () => {
  viewport.resize(window.innerWidth, window.innerHeight);
});
viewport.on('double-click', () => {
  viewport.animate({ scale: 1.1, position: { x: 0, y: 40 }, time: 350 });
});

// ---------- 场景图层 ----------
const world = new Container();
world.y = 230;
viewport.addChild(world);

const wheelBack = new Container();    // 轮盘盘面(静止,位于泥坯后方)
const wheelSpin = new Container();    // 轮盘刻度 / 动感弧(旋转)
const clayLayer = new Container();    // 泥坯侧视(静止,位于轮盘之上)
const crackLayer = new Container();   // 裂纹 / 飞溅
world.addChild(wheelBack, wheelSpin, clayLayer, crackLayer);

// 台座
const pedestal = new Graphics();
pedestal
  .rect(-46, 0, 92, 130).fill({ color: 0x2a241e })
  .rect(-58, 128, 116, 14).fill({ color: 0x3a322a })
  .rect(-70, 142, 140, 12).fill({ color: 0x4a4036 });
world.addChildAt(pedestal, 0);

// 轮盘盘面
const wheel = new Graphics();
wheelBack.addChild(wheel);
// 旋转参考刻度 + 动感弧
const wheelMarks = new Graphics();
const wheelBlur = new Graphics();
wheelSpin.addChild(wheelMarks, wheelBlur);

// 泥团(静止侧视)
const clayGfx = new Graphics();
clayLayer.addChild(clayGfx);

// 裂纹/飞溅叠加层
const crackGfx = new Graphics();
crackLayer.addChild(crackGfx);

// 塌陷方向标记(世界静止层,指向坍侧)
const collapseArrow = new Graphics();
clayLayer.addChild(collapseArrow);

// ---------- 模拟状态 ----------
let state = createState();
let timeline = new Timeline(state.seed);
let rpm = 40;
let moisture = 55;
let wheelAngle = 0;

// ---------- 轮盘绘制 ----------
function drawWheel() {
  wheel.clear();
  wheel
    .ellipse(0, 0, DISC_R, 20).fill({ color: 0x5b4f42 })
    .ellipse(0, -2, DISC_R - 6, 16).fill({ color: 0x6e6051 })
    .ellipse(0, -4, DISC_R - 16, 11).fill({ color: 0x4a4036 });
}
function drawWheelSpin() {
  wheelMarks.clear();
  wheelBlur.clear();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    wheelMarks
      .moveTo(Math.cos(a) * (DISC_R - 14), Math.sin(a) * 3 - 4)
      .lineTo(Math.cos(a) * (DISC_R - 6), Math.sin(a) * 2 - 4)
      .stroke({ width: 1.5, color: 0x8a7a68, alpha: 0.7 });
  }
  // 转速动感弧线(转速越高越明显)
  const n = rpm / 100;
  if (n > 0.15) {
    for (let i = 0; i < 3; i++) {
      const a0 = i * 2.1 + wheelAngle * 1.4;
      const span = 0.5 + n * 1.1;
      wheelBlur
        .arc(0, -3, DISC_R - 10 - i * 7, a0, a0 + span)
        .stroke({ width: 2, color: 0xb8a790, alpha: 0.15 + n * 0.35 });
    }
  }
}
drawWheel();
drawWheelSpin();

// ---------- 泥团剖面绘制(侧视,只保留轮廓+厚度+裂纹) ----------
function ringY(i) {
  return -((i / (N_RINGS - 1)) * state.H);
}

// Catmull-Rom 平滑折线
function smoothPath(g, pts) {
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    g.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
  }
}

function drawClay() {
  const g = clayGfx;
  g.clear();

  const left = [], right = [], innerL = [], innerR = [];
  for (let i = 0; i < N_RINGS; i++) {
    const ring = state.rings[i];
    const y = ringY(i);
    left.push({ x: -ring.r + ring.off, y });
    right.push({ x: ring.r + ring.off, y });
    if (ring.in > 0.4) {
      innerL.push({ x: -ring.in + ring.off, y });
      innerR.push({ x: ring.in + ring.off, y });
    }
  }
  const baseY = ringY(0);
  const top = state.rings[N_RINGS - 1];
  const topY = ringY(N_RINGS - 1);

  // 底部与轮盘接触的椭圆(把尖角收进盘面,同时表现泥团的圆底)
  const baseR = state.rings[0].r;
  g.ellipse(state.rings[0].off, baseY, baseR * 0.98, baseR * 0.24)
    .fill({ color: CLAY_DARK, alpha: 0.5 });

  // 外轮廓:左缘由下到上、再右缘由上到下,组成一条同向闭合点列
  const outline = [...left, ...right.slice().reverse()];
  g.moveTo(outline[0].x, outline[0].y);
  smoothPath(g, outline);
  g.closePath().fill({ color: CLAY_COLOR });

  // 右侧受光面
  const shine = right.map((p, i) => ({ x: left[i].x + (p.x - left[i].x) * 0.62, y: p.y }));
  g.moveTo(shine[0].x, shine[0].y);
  smoothPath(g, shine);
  smoothPath(g, right.slice().reverse());
  g.closePath().fill({ color: CLAY_LIGHT, alpha: 0.32 });

  // 外轮廓描边
  g.moveTo(outline[0].x, outline[0].y);
  smoothPath(g, outline);
  g.closePath().stroke({ width: 2, color: CLAY_DARK, alpha: 0.9 });

  // 内腔:内壁暗面 + 口沿椭圆(直观呈现壁厚)
  if (innerL.length > 1) {
    const innerLoop = [...innerL, ...innerR.slice().reverse()];
    g.moveTo(innerLoop[0].x, innerLoop[0].y);
    smoothPath(g, innerLoop);
    g.closePath().fill({ color: 0x241812, alpha: 0.92 });

    // 口沿椭圆仅在顶部确实敞开时绘制;收口末期顶部环带已闭合为实心
    if (top.in > 1.5) {
      // 口沿:外圈泥色环 + 内腔暗椭圆,环宽即顶部壁厚,厚度变化一眼可见
      const ryO = Math.max(4, top.r * 0.24);
      const ryI = Math.max(3, top.in * 0.24);
      g.ellipse(top.off, topY, top.r, ryO)
        .fill({ color: CLAY_LIGHT })
        .stroke({ width: 1.5, color: CLAY_DARK, alpha: 0.8 });
      g.ellipse(top.off, topY, top.in, ryI)
        .fill({ color: 0x160e09 });
    }
  }

  // 裂纹与飞溅在独立图层绘制(随轮盘角度变化)
}

// ---------- 裂纹 / 飞溅叠加层 ----------
function drawCracks() {
  const g = crackGfx;
  g.clear();

  // 裂纹:暗线;随轮盘旋转转到前半周时更清晰,转到背面时淡出
  for (const c of state.cracks) {
    const ring = state.rings[c.ring];
    if (!ring || c.severity <= 0.01) continue;
    const a = c.angle + wheelAngle;
    const yc = ringY(c.ring);
    const len = c.len ?? c.severity * 20;
    const x0 = ring.off + ring.r * Math.cos(a);
    const y0 = yc + ring.r * 0.16 * Math.sin(a);
    const front = -Math.sin(a); // 前半周为正
    const alpha = clamp(0.12 + 0.88 * front, 0.06, 1) * (0.4 + 0.6 * c.severity);
    const x1 = x0 - Math.sign(Math.cos(a) || 1) * len * 0.55;
    const y1 = y0 + len;
    g.moveTo(x0, y0)
      .lineTo(x1, y1)
      .stroke({ width: 1 + c.severity * 1.6, color: CRACK_COLOR, alpha });
    if (c.severity > 0.45) {
      g.moveTo(x1, y1)
        .lineTo(x1 - 4, y1 + len * 0.4)
        .stroke({ width: 1, color: CRACK_COLOR, alpha: alpha * 0.8 });
    }
  }

  // 飞溅泥点
  for (const sp of state.splats) {
    const a = state.collapseSide + wheelAngle;
    const x = sp.x * Math.cos(a);
    const y = -2 + sp.x * 0.16 * Math.sin(a);
    const front = -Math.sin(a);
    g.circle(x, y, sp.r).fill({ color: SPLAT_COLOR, alpha: clamp(0.25 + 0.7 * front, 0.1, 0.9) });
  }
}

// ---------- 塌陷方向箭头 ----------
function drawCollapseArrow() {
  collapseArrow.clear();
  const el = $('collapse-badge');
  if (!state.collapsed) {
    el.classList.remove('show');
    return;
  }
  const a = state.collapseSide;
  // 按水平分量判定左/右侧;正前/正后方(cos≈0)归到右侧,避免退化到中心
  const dir = Math.cos(a) >= 0 ? 1 : -1;
  const d = DISC_R + 24;
  // 轮盘外缘的红色三角,指向塌陷起始的一侧(保证最小水平偏移)
  const ax = dir * Math.max(Math.abs(Math.cos(a)) * d, DISC_R * 0.55);
  collapseArrow
    .moveTo(ax, -10)
    .lineTo(ax + dir * 16, 0)
    .lineTo(ax, 10)
    .closePath()
    .fill({ color: 0xd8573f })
    .stroke({ width: 1, color: 0x2a1410 });
  // HTML 浮层指示牌:左/右对应塌陷侧
  el.textContent = dir > 0 ? '塌陷从右侧开始 →' : '← 塌陷从左侧开始';
  el.classList.toggle('left', dir < 0);
  el.classList.add('show');
}

// ---------- 量测面板 ----------
function fmt(n, d = 1) {
  return n.toLocaleString('zh-CN', { maximumFractionDigits: d, minimumFractionDigits: d });
}
function updateReadouts() {
  const m = metrics(state);
  $('r-volume').textContent = fmt(m.volume, 0);
  $('r-area').textContent = fmt(m.area, 0);
  const tEl = $('r-thickness');
  tEl.textContent = fmt(m.thickness, 2);
  tEl.classList.toggle('warn', state.collapsed);
  $('r-radius').textContent = fmt(m.maxR, 1);
  $('r-height').textContent = fmt(m.height, 1);
  const rc = state.collapsed ? null : criticalRpm(state, moisture);
  $('r-critical').textContent = rc === null ? '—' : fmt(rc, 1);
  $('r-critical').classList.toggle('warn', rc !== null && rpm >= rc);
  $('r-cracks').textContent = String(state.cracks.length);
  const st = $('r-state');
  if (state.collapsed) { st.textContent = '已塌陷'; st.classList.add('warn'); }
  else if (state.cracks.length) { st.textContent = '出现裂纹'; st.classList.add('warn'); }
  else { st.textContent = '稳定'; st.classList.remove('warn'); }
}

// ---------- 步骤列表 ----------
const listEl = $('stage-list');
STAGES.forEach((st, i) => {
  const div = document.createElement('div');
  div.className = 'stage-item';
  div.dataset.i = i;
  div.innerHTML = `<span class="idx">${i + 1}</span><span>${st.name}</span><span class="range">${st.start}–${st.end}%</span>`;
  div.addEventListener('click', () => {
    const slider = $('progress');
    slider.value = st.start;
    onProgressInput(+slider.value);
  });
  listEl.appendChild(div);
});

function updateStageActive() {
  const p = state.p;
  document.querySelectorAll('.stage-item').forEach((el, i) => {
    const st = STAGES[i];
    el.classList.toggle('active', p >= st.start && p < st.end);
    el.classList.toggle('done', p >= st.end);
  });
}

// ---------- 状态条 ----------
let statusTimer = null;
function flashStatus(text, cls = '', persist = false) {
  const el = $('status');
  el.textContent = text;
  el.className = cls;
  if (statusTimer) clearTimeout(statusTimer);
  if (!persist) {
    statusTimer = setTimeout(() => {
      el.textContent = state.collapsed ? '坯体已塌陷 —— 回拖进度条可查看塌陷过程,或重新揉泥' : defaultHint();
      el.className = state.collapsed ? 'collapse' : '';
    }, 2600);
  }
}
function defaultHint() {
  if (state.cracks.length) return '泥坯出现裂纹 —— 降低转速或提高含水率,回拖后可重新尝试';
  return '拖动进度条推进工艺;回拖可精确复原当时的形状、壁厚与裂纹';
}

// ---------- 控件 ----------
function onProgressInput(target) {
  timeline.seek(state, target, rpm, moisture);
  $('progress').value = state.p;
  $('v-progress').textContent = `${Math.round(state.p)}%`;
  drawClay();
  drawCracks();
  drawCollapseArrow();
  updateReadouts();
  updateStageActive();
  if (state.collapsed) flashStatus('坯体已塌陷 —— 回拖进度条查看裂纹与形变历史', 'collapse', true);
}
$('progress').addEventListener('input', (e) => onProgressInput(+e.target.value));

// 转速旋钮:垂直拖拽 + 滚轮
const knobPointer = $('knob-pointer');
function setRpm(v, announce = false) {
  rpm = clamp(Math.round(v), 0, 100);
  $('v-rpm').textContent = rpm;
  const ang = -135 + (rpm / 100) * 270;
  knobPointer.style.transform = `rotate(${ang}deg)`;
  timeline.markControlChange(state);
  if (announce) flashStatus('转速已改变 —— 继续向前拖动进度条将按新转速重新演化', 'branch');
  updateReadouts();
}
let dragY = null, dragRpm = rpm;
$('knob-wrap').addEventListener('pointerdown', (e) => {
  dragY = e.clientY; dragRpm = rpm;
  e.target.setPointerCapture?.(e.pointerId);
});
window.addEventListener('pointermove', (e) => {
  if (dragY === null) return;
  setRpm(dragRpm - (e.clientY - dragY) * 0.8, true);
});
window.addEventListener('pointerup', () => { dragY = null; });
$('knob-wrap').addEventListener('wheel', (e) => {
  e.preventDefault();
  setRpm(rpm + (e.deltaY < 0 ? 3 : -3), true);
}, { passive: false });

// 含水率
$('moisture').addEventListener('input', (e) => {
  moisture = +e.target.value;
  $('v-moisture').textContent = `${moisture}%`;
  timeline.markControlChange(state);
  flashStatus(
    moisture < 30 ? '含水率低:泥料变硬,拉高易先开裂后塌陷'
      : moisture > 75 ? '含水率高:泥料稀软,高转速下会直接屈服塌落'
      : '含水率已改变 —— 继续向前拖动进度条将按新含水率重新演化',
    'branch'
  );
  updateReadouts();
});

// 重新揉泥
$('reset').addEventListener('click', () => {
  const seed = Math.floor(Math.random() * 1e9);
  state = timeline.reset(seed);
  $('progress').value = 0;
  $('v-progress').textContent = '0%';
  collapseArrow.clear();
  drawClay();
  drawCracks();
  drawCollapseArrow();
  updateReadouts();
  updateStageActive();
  flashStatus('新泥团已上轮盘(每次揉泥的薄弱侧随机分布)', '', false);
});

// 临界壁厚预置:推到收口前,把转速放到屈服临界的 97%
$('preset').addEventListener('click', () => {
  const seed = Math.floor(Math.random() * 1e9);
  state = timeline.reset(seed);
  timeline.seek(state, 90, 30, moisture);
  const rc = criticalRpm(state, moisture);
  setRpm(rc - 2.5);
  timeline.markControlChange(state);
  $('progress').value = state.p;
  $('v-progress').textContent = `${Math.round(state.p)}%`;
  drawClay();
  drawCracks();
  updateReadouts();
  updateStageActive();
  flashStatus(
    `临界预置:当前壁厚 ${fmt(metrics(state).thickness, 2)},临界转速 ${fmt(rc, 1)}(旋钮已设到 ${fmt(rpm, 1)})。再高一点就可能塌 —— 微调转速/含水率,观察塌陷从哪一侧开始`,
    'branch', true
  );
});

// ---------- 主循环 ----------
app.ticker.add((ticker) => {
  const dt = ticker.deltaMS / 1000;
  // 轮盘旋转(纯视觉):盘面静止,刻度/动感弧旋转;泥坯侧视轮廓保持静止
  wheelAngle = (wheelAngle + dt * rpm * 0.045) % (Math.PI * 2);
  wheelSpin.rotation = wheelAngle;
  drawWheelSpin();
  // 塌陷实时形变
  if (state.collapsed && state.collapseT < 1) {
    tickCollapse(state, dt);
    drawClay();
    updateReadouts();
  }
  // 裂纹/飞溅的朝向随轮盘变化,每帧重绘
  drawCracks();
});

// ---------- 初始 ----------
drawClay();
drawCracks();
updateReadouts();
updateStageActive();
